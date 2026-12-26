from __future__ import annotations

import re
from datetime import date
from typing import Optional

from pramaan.extraction.schema import DocumentExtraction, FieldChecks

_CURRENCY_RE = re.compile(r"[₹$€£,\s]")
_GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")
_GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
_VALID_CURRENCIES = {"INR", "USD", "EUR", "GBP"}


def parse_indian_number(raw: str | float | int | None) -> Optional[float]:
    """Parse Indian-formatted numbers like '1,41,600' or '₹14,160/-' into float."""
    if raw is None:
        return None
    if isinstance(raw, (int, float)):
        return float(raw)
    cleaned = _CURRENCY_RE.sub("", str(raw).strip()).removesuffix("/-")
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def validate_gstin(gstin: str | None) -> bool:
    """Validate 15-char Indian GSTIN format and mod-36 check digit."""
    if not gstin:
        return False
    code = gstin.strip().upper()
    if not _GSTIN_RE.match(code):
        return False
    total = 0
    for i, ch in enumerate(code[:14]):
        val = _GSTIN_CHARS.index(ch)
        factor = 1 if i % 2 == 0 else 2
        prod = val * factor
        total += (prod // 36) + (prod % 36)
    expected = _GSTIN_CHARS[(36 - (total % 36)) % 36]
    return code[14] == expected


def validate_date_order(issue_date: str | None, due_date: str | None) -> bool:
    """Check ISO date ordering: issue_date <= due_date."""
    if not issue_date or not due_date:
        return False
    try:
        d1 = date.fromisoformat(issue_date.strip())
        d2 = date.fromisoformat(due_date.strip())
        return d1 <= d2
    except ValueError:
        return False


def _decimal_places_ok(val: float | None) -> bool:
    if val is None or val < 0:
        return False
    return abs(round(val, 2) - val) < 1e-4


class RuleEngine:
    """Deterministic hard-rule verifier for invoices and purchase orders."""

    def __init__(
        self,
        arithmetic_tolerance: float = 1.0,
        tax_rate_tolerance: float = 0.015,
    ) -> None:
        self.arithmetic_tolerance = arithmetic_tolerance
        self.tax_rate_tolerance = tax_rate_tolerance

    def evaluate_document(self, doc: DocumentExtraction) -> dict[str, FieldChecks]:
        checks: dict[str, FieldChecks] = {}

        # Global document-level checks
        currency_ok = doc.currency.upper() in _VALID_CURRENCIES
        gstin_ok = validate_gstin(doc.gstin)
        date_ok = validate_date_order(doc.issue_date, doc.due_date)

        # Line-item subtotal check
        line_sum = 0.0
        line_items_ok = len(doc.line_items) > 0
        for item in doc.line_items:
            if item.quantity is None or item.unit_price is None or item.line_total is None:
                line_items_ok = False
                continue
            if abs(item.quantity * item.unit_price - item.line_total) > self.arithmetic_tolerance:
                line_items_ok = False
            line_sum += item.line_total

        subtotal_arith_ok = (
            doc.subtotal is not None
            and line_items_ok
            and abs(doc.subtotal - line_sum) <= self.arithmetic_tolerance
        )

        # Tax-rate consistency
        tax_ok = False
        if doc.subtotal is not None and doc.tax_amount is not None and doc.tax_rate is not None:
            expected_tax = doc.subtotal * doc.tax_rate
            tol = max(self.arithmetic_tolerance, self.tax_rate_tolerance * doc.subtotal)
            tax_ok = abs(doc.tax_amount - expected_tax) <= tol

        # Grand total check: total = subtotal + tax - discount
        total_arith_ok = False
        if (
            doc.subtotal is not None
            and doc.tax_amount is not None
            and doc.discount is not None
            and doc.total is not None
        ):
            expected_total = doc.subtotal + doc.tax_amount - doc.discount
            total_arith_ok = abs(doc.total - expected_total) <= self.arithmetic_tolerance

        # Build per-field checks
        field_values = {
            "gstin": doc.gstin,
            "issue_date": doc.issue_date,
            "subtotal": doc.subtotal,
            "tax_amount": doc.tax_amount,
            "discount": doc.discount,
            "total": doc.total,
        }

        for fname, val in field_values.items():
            missing_or_abstained = (val is None) or (fname in doc.model_abstained_fields)
            dup_cands = doc.duplicate_candidates.get(fname, [])
            dup_ok = len({str(c) for c in dup_cands}) <= 1

            fc = FieldChecks(
                required_present=not missing_or_abstained,
                schema_valid=not missing_or_abstained,
                duplicate_conflict=dup_ok,
                decimal_sanity=currency_ok if not isinstance(val, (int, float)) else (currency_ok and _decimal_places_ok(float(val))),
            )

            if fname == "gstin":
                fc.gstin = gstin_ok
            elif fname == "issue_date":
                fc.date_order = date_ok
            elif fname == "subtotal":
                fc.arithmetic = subtotal_arith_ok
                fc.cross_field = subtotal_arith_ok
            elif fname == "tax_amount":
                fc.tax_rate = tax_ok
                fc.arithmetic = tax_ok
                fc.cross_field = tax_ok
            elif fname == "total":
                fc.arithmetic = total_arith_ok
                fc.cross_field = total_arith_ok

            checks[fname] = fc

        return checks
