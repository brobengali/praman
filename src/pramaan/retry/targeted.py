from __future__ import annotations

from pathlib import Path
from typing import Any

from PIL import Image

from pramaan.extraction.schema import DocumentExtraction
from pramaan.inference.patram_client import PatramClient
from pramaan.verification.rules import parse_indian_number


def crop_field_region(
    image_path: Path,
    bbox: tuple[int, int, int, int] | None,
    out_path: Path,
    pad: int = 16,
) -> Path:
    """Crop a field region from the page image for targeted re-reading."""
    if bbox is None or not image_path.exists():
        return image_path
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.open(image_path).convert("RGB")
    w, h = img.size
    x1, y1, x2, y2 = bbox
    crop = img.crop((max(0, x1 - pad), max(0, y1 - pad), min(w, x2 + pad), min(h, y2 + pad)))
    crop.save(out_path)
    return out_path


def run_targeted_retry(
    client: PatramClient,
    doc: DocumentExtraction,
    image_path: Path,
    field_name: str,
    crops_dir: Path,
) -> tuple[Any, float, bool]:
    """
    Re-read a single suspicious field once using a cropped region.
    Returns (new_value, new_confidence, abstained).
    """
    bbox = doc.field_bboxes.get(field_name)
    crop_path = crop_field_region(
        image_path=image_path,
        bbox=bbox,
        out_path=crops_dir / f"{doc.doc_id}_{field_name}.png",
    )
    prompt = (
        f"Read ONLY the field '{field_name}' from this cropped document region. "
        "Return strict JSON: {\"field\": ..., \"value\": ..., \"confidence\": 0-1, \"abstain\": bool}. "
        "If unreadable or occluded, set abstain=true."
    )
    resp = client.predict(
        image_path=crop_path,
        prompt=prompt,
        doc_id=doc.doc_id,
        region_field=field_name,
    )
    if resp.abstained or not resp.parsed_json:
        return None, 0.25, True

    raw_val = resp.parsed_json.get("value")
    conf = float(resp.parsed_json.get("confidence", 0.85))
    if field_name in ("subtotal", "tax_amount", "discount", "total"):
        parsed_num = parse_indian_number(raw_val)
        return parsed_num, conf, parsed_num is None
    return raw_val, conf, raw_val is None
