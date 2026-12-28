from __future__ import annotations

import base64
import json
import os
from pathlib import Path
from typing import Any, Protocol

import httpx

from .indian_numbers import format_inr, parse_indian_number
from .schemas import CounterfactualReading, ExtractedDocument, LineItem


class PatramClient(Protocol):
    def extract_document(self, image_path: Path, prompt_variant: str = "standard") -> ExtractedDocument: ...

    def reextract_field(
        self,
        image_path: Path,
        field_name: str,
        variant: str,
        prompt_variant: str = "standard",
    ) -> CounterfactualReading: ...


class PatramVLMClient:
    """OpenAI-compatible VLM client for Patram 1.5 (vLLM / TGI / local GPU server)."""

    def __init__(
        self,
        base_url: str | None = None,
        api_key: str | None = None,
        model: str | None = None,
        timeout: float = 45.0,
    ) -> None:
        self.base_url = (base_url or os.getenv("PATRAM_BASE_URL", "")).rstrip("/")
        self.api_key = api_key or os.getenv("PATRAM_API_KEY", "EMPTY")
        self.model = model or os.getenv("PATRAM_MODEL", "patram-1.5")
        self.timeout = timeout

    @property
    def is_configured(self) -> bool:
        return bool(self.base_url)

    def _encode_image(self, image_path: Path) -> str:
        data = image_path.read_bytes()
        return base64.b64encode(data).decode("ascii")

    def _chat_vision(self, image_path: Path, prompt: str) -> str:
        b64 = self._encode_image(image_path)
        payload = {
            "model": self.model,
            "temperature": 0.0,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
                    ],
                }
            ],
        }
        headers = {"Authorization": f"Bearer {self.api_key}"}
        with httpx.Client(timeout=self.timeout) as client:
            resp = client.post(f"{self.base_url}/chat/completions", json=payload, headers=headers)
            resp.raise_for_status()
            return resp.json()["choices"][0]["message"]["content"]

    @staticmethod
    def _extract_json_dict(raw: str) -> dict[str, Any]:
        text = raw.strip()
        if text.startswith("```"):
            lines = [ln for ln in text.splitlines() if not ln.strip().startswith("```")]
            text = "\n".join(lines).strip()
        try:
            obj = json.loads(text)
            if isinstance(obj, dict):
                return obj
        except json.JSONDecodeError:
            start = text.find("{")
            end = text.rfind("}")
            if start != -1 and end > start:
                obj = json.loads(text[start : end + 1])
                if isinstance(obj, dict):
                    return obj
        raise ValueError("Model returned unreadable or non-JSON output.")

    def extract_document(self, image_path: Path, prompt_variant: str = "standard") -> ExtractedDocument:
        prompt = (
            "Extract invoice or purchase order fields as strict JSON with keys: "
            "doc_id, doc_type ('gst_invoice' or 'purchase_order'), vendor_name, invoice_number, "
            "date (YYYY-MM-DD), gstin, line_items (list of {description, quantity, unit_price, line_total}), "
            "subtotal, tax_rate (decimal e.g. 0.18), gst_amount, discount, total. "
            "If a field is unreadable or missing, return null rather than guessing."
        )
        if prompt_variant == "alt":
            prompt += " Pay special attention to Indian comma formatting (lakhs/crores) and decimal points."
        raw = self._chat_vision(image_path, prompt)
        data = self._extract_json_dict(raw)

        parsed_items: list[LineItem] = []
        for it in data.get("line_items") or []:
            if not isinstance(it, dict):
                continue
            q = parse_indian_number(it.get("quantity")) or 0.0
            up = parse_indian_number(it.get("unit_price")) or 0.0
            lt = parse_indian_number(it.get("line_total"))
            if lt is None:
                lt = round(q * up, 2)
            parsed_items.append(
                LineItem(
                    description=str(it.get("description") or "Line item"),
                    quantity=q,
                    unit_price=up,
                    line_total=lt,
                )
            )

        subtotal = parse_indian_number(data.get("subtotal")) or 0.0
        gst_amount = parse_indian_number(data.get("gst_amount")) or 0.0
        discount = parse_indian_number(data.get("discount")) or 0.0
        total = parse_indian_number(data.get("total")) or 0.0
        tax_rate_raw = parse_indian_number(data.get("tax_rate"))
        tax_rate = tax_rate_raw if tax_rate_raw is not None else (0.18 if subtotal == 0 else round(gst_amount / subtotal, 2))
        if tax_rate > 1.0:
            tax_rate = round(tax_rate / 100.0, 4)

        doc_type = data.get("doc_type")
        if doc_type not in ("gst_invoice", "purchase_order"):
            doc_type = "gst_invoice"

        return ExtractedDocument(
            doc_id=str(data.get("doc_id") or image_path.parent.name),
            doc_type=doc_type,
            vendor_name=str(data.get("vendor_name") or "Unknown Vendor"),
            invoice_number=str(data.get("invoice_number") or "UNKNOWN"),
            date=str(data.get("date") or ""),
            gstin=data.get("gstin"),
            line_items=parsed_items,
            subtotal=subtotal,
            tax_rate=tax_rate,
            gst_amount=gst_amount,
            discount=discount,
            total=total,
            raw_field_texts={k: str(v) for k, v in data.items() if v is not None},
            field_bboxes={},
        )

    def reextract_field(
        self,
        image_path: Path,
        field_name: str,
        variant: str,
        prompt_variant: str = "standard",
    ) -> CounterfactualReading:
        prompt = (
            f"Read ONLY the value for '{field_name}' from this document image/region. "
            "Return JSON: {\"raw_text\": \"...\", \"confidence\": 0.0-1.0}."
        )
        if prompt_variant == "alt":
            prompt += " Verify every digit and comma carefully."
        raw = self._chat_vision(image_path, prompt)
        data = self._extract_json_dict(raw)
        raw_text = str(data.get("raw_text", ""))
        parsed = parse_indian_number(raw_text)
        return CounterfactualReading(
            variant=variant,  # type: ignore[arg-type]
            raw_text=raw_text,
            parsed_value=parsed,
            confidence=float(data.get("confidence", 0.85)),
        )


class BYOEExtractionAdapter:
    """
    Bring Your Own Extraction adapter when live Patram inference is unavailable.
    Validates user-supplied extraction JSON and honestly marks visual re-reading as unavailable.
    """

    def __init__(self, doc_id: str, payload: dict[str, Any]) -> None:
        self.doc_id = doc_id
        self.payload = payload

    def extract_document(self, image_path: Path, prompt_variant: str = "standard") -> ExtractedDocument:
        data = self.payload
        parsed_items: list[LineItem] = []
        for it in data.get("line_items") or []:
            if not isinstance(it, dict):
                continue
            q = parse_indian_number(it.get("quantity")) or 0.0
            up = parse_indian_number(it.get("unit_price")) or 0.0
            lt = parse_indian_number(it.get("line_total"))
            if lt is None:
                lt = round(q * up, 2)
            parsed_items.append(
                LineItem(
                    description=str(it.get("description") or "Line item"),
                    quantity=q,
                    unit_price=up,
                    line_total=lt,
                )
            )

        subtotal = parse_indian_number(data.get("subtotal"))
        gst_amount = parse_indian_number(data.get("gst_amount"))
        discount = parse_indian_number(data.get("discount"))
        if discount is None:
            discount = 0.0
        total = parse_indian_number(data.get("total"))
        tax_rate = parse_indian_number(data.get("tax_rate"))
        if tax_rate is None:
            tax_rate = 0.18 if not subtotal or gst_amount is None else round(gst_amount / subtotal, 2)
        if tax_rate > 1.0:
            tax_rate = round(tax_rate / 100.0, 4)

        doc_type = data.get("doc_type")
        if doc_type not in ("gst_invoice", "purchase_order"):
            doc_type = "gst_invoice"

        return ExtractedDocument(
            doc_id=self.doc_id,
            doc_type=doc_type,
            vendor_name=str(data.get("vendor_name") or "User-Provided Extraction"),
            invoice_number=str(data.get("invoice_number") or self.doc_id),
            date=str(data.get("date") or ""),
            gstin=data.get("gstin"),
            line_items=parsed_items,
            subtotal=subtotal,
            tax_rate=tax_rate,
            gst_amount=gst_amount,
            discount=discount,
            total=total,
            raw_field_texts={k: str(v) for k, v in data.items() if v is not None},
            field_bboxes={},
        )

    def reextract_field(
        self,
        image_path: Path,
        field_name: str,
        variant: str,
        prompt_variant: str = "standard",
    ) -> CounterfactualReading:
        return CounterfactualReading(
            variant=variant,  # type: ignore[arg-type]
            raw_text="Unavailable (BYOE mode)",
            parsed_value=None,
            confidence=0.0,
        )
        return CounterfactualReading(
            variant=variant,  # type: ignore[arg-type]
            raw_text=raw_text,
            parsed_value=parsed,
            confidence=float(data.get("confidence", 0.85)),
        )


class BenchmarkPatramAdapter:
    """
    Reproducible local adapter backed by Pramaan-Bench document manifests.
    Models realistic Patram 1.5 full-page extraction failures vs targeted crop re-extraction
    so the full verification, constraint graph, and benchmark suite can run without a local GPU.
    """

    def __init__(self, doc_manifest: dict[str, Any]) -> None:
        self.manifest = doc_manifest

    def extract_document(self, image_path: Path, prompt_variant: str = "standard") -> ExtractedDocument:
        gt = self.manifest["ground_truth"]
        initial = self.manifest.get("initial_extraction") or gt
        if prompt_variant == "alt" and self.manifest.get("alt_prompt_extraction"):
            initial = self.manifest["alt_prompt_extraction"]

        line_items = [LineItem(**it) for it in initial.get("line_items", [])]
        return ExtractedDocument(
            doc_id=self.manifest["doc_id"],
            doc_type=self.manifest["doc_type"],
            vendor_name=initial["vendor_name"],
            invoice_number=initial["invoice_number"],
            date=initial["date"],
            gstin=initial.get("gstin"),
            line_items=line_items,
            subtotal=float(initial["subtotal"]) if initial.get("subtotal") is not None else None,
            tax_rate=float(initial.get("tax_rate", 0.18)),
            gst_amount=float(initial["gst_amount"]) if initial.get("gst_amount") is not None else None,
            discount=float(initial.get("discount", 0.0)) if initial.get("discount") is not None else 0.0,
            total=float(initial["total"]) if initial.get("total") is not None else None,
            raw_field_texts=initial.get("raw_field_texts", {}),
            field_bboxes=self.manifest.get("field_bboxes", {}),
        )

    def reextract_field(
        self,
        image_path: Path,
        field_name: str,
        variant: str,
        prompt_variant: str = "standard",
    ) -> CounterfactualReading:
        gt = self.manifest["ground_truth"]
        corruption = self.manifest.get("corruption", "none")
        printed = self.manifest.get("printed_values", gt)

        # Determine what the printed document actually shows for this field
        printed_val = self._get_field_val(printed, field_name)
        initial_val = self._get_field_val(self.manifest.get("initial_extraction", gt), field_name)

        # Under targeted crop + enhancement, Patram recovers from full-page extraction errors
        # unless the document itself is severely occluded (stamp_overlap / missing_info)
        # or the printed total itself is genuinely wrong (source_math_error).
        if corruption in ("stamp_overlap", "missing_info") and field_name == self.manifest.get("corrupted_field"):
            if variant in ("original", "cropped"):
                raw_text = "?" if corruption == "missing_info" else str(initial_val)
                return CounterfactualReading(
                    variant=variant,  # type: ignore[arg-type]
                    raw_text=raw_text,
                    parsed_value=None if corruption == "missing_info" else initial_val,
                    confidence=0.35,
                )
            # Even contrast/upscale has low confidence on heavy occlusion
            return CounterfactualReading(
                variant=variant,  # type: ignore[arg-type]
                raw_text=format_inr(printed_val) if corruption == "stamp_overlap" else "?",
                parsed_value=printed_val if corruption == "stamp_overlap" else None,
                confidence=0.42 if corruption == "stamp_overlap" else 0.15,
            )

        if variant == "original":
            raw_text = format_inr(initial_val) if isinstance(initial_val, (int, float)) else str(initial_val)
            return CounterfactualReading(
                variant="original",
                raw_text=raw_text,
                parsed_value=initial_val,
                confidence=0.72,
            )

        # Cropped / contrast_enhanced / upscaled_2x / alt_prompt recover the printed value
        repair_conf = {"cropped": 0.88, "contrast_enhanced": 0.94, "upscaled_2x": 0.96, "alt_prompt": 0.91}.get(
            variant, 0.85
        )
        # Motion blur needs contrast/upscaled to recover cleanly
        if corruption == "motion_blur" and variant == "cropped" and field_name == self.manifest.get("corrupted_field"):
            return CounterfactualReading(
                variant="cropped",
                raw_text=format_inr(initial_val) if isinstance(initial_val, (int, float)) else str(initial_val),
                parsed_value=initial_val,
                confidence=0.61,
            )

        raw_text = format_inr(printed_val) if isinstance(printed_val, (int, float)) else str(printed_val)
        return CounterfactualReading(
            variant=variant,  # type: ignore[arg-type]
            raw_text=raw_text,
            parsed_value=printed_val,
            confidence=repair_conf,
        )

    @staticmethod
    def _get_field_val(source: dict[str, Any], field_name: str) -> Any:
        if field_name == "invoice_total":
            return source.get("total")
        if field_name.startswith("line_") and source.get("line_items"):
            parts = field_name.split("_")
            idx = int(parts[1])
            sub = "_".join(parts[2:])
            key = "line_total" if sub == "total" else sub
            return source["line_items"][idx].get(key)
        return source.get(field_name)
