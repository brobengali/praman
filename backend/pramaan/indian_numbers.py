from __future__ import annotations

import re
from typing import Optional


_CURRENCY_RE = re.compile(r"[₹$€£,\s]")
_CONFUSABLE_TRANS = str.maketrans({"O": "0", "o": "0", "I": "1", "l": "1", "S": "5", "B": "8"})


def parse_indian_number(raw: str | float | int | None, repair_ocr_confusables: bool = False) -> Optional[float]:
    """Parse Indian-formatted numbers such as '₹1,41,600', '14,160.00', or '12' into float."""
    if raw is None:
        return None
    if isinstance(raw, (int, float)):
        return float(raw)

    text = str(raw).strip()
    if not text:
        return None

    if repair_ocr_confusables:
        # Only apply to numeric tokens after stripping currency symbols
        cleaned = _CURRENCY_RE.sub("", text).translate(_CONFUSABLE_TRANS)
    else:
        cleaned = _CURRENCY_RE.sub("", text)

    # Handle trailing /- in Indian invoices (e.g., "14,160/-")
    cleaned = cleaned.removesuffix("/-")

    try:
        return float(cleaned)
    except ValueError:
        match = re.search(r"-?\d+(?:\.\d+)?", cleaned)
        if match:
            try:
                return float(match.group(0))
            except ValueError:
                return None
        return None


def format_inr(value: float | int | None, include_symbol: bool = True) -> str:
    """Format a number using Indian numbering system (lakhs/crores), e.g. 141600 -> ₹1,41,600."""
    if value is None:
        return "—"
    negative = value < 0
    val = abs(float(value))
    if val.is_integer():
        int_part = str(int(round(val)))
        dec_part = ""
    else:
        s = f"{val:.2f}"
        int_part, dec_part = s.split(".")
        if dec_part == "00":
            dec_part = ""
        else:
            dec_part = "." + dec_part

    if len(int_part) <= 3:
        grouped = int_part
    else:
        last3 = int_part[-3:]
        rest = int_part[:-3]
        parts = []
        while len(rest) > 2:
            parts.append(rest[-2:])
            rest = rest[:-2]
        if rest:
            parts.append(rest)
        grouped = ",".join(reversed(parts)) + "," + last3

    prefix = "-" if negative else ""
    symbol = "₹" if include_symbol else ""
    return f"{prefix}{symbol}{grouped}{dec_part}"
