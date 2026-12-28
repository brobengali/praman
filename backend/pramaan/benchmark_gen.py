from __future__ import annotations

import json
import math
import random
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from faker import Faker
from PIL import Image, ImageDraw, ImageFont

from .indian_numbers import format_inr

IMG_W, IMG_H = 840, 1080


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        [
            "C:/Windows/Fonts/segoeuib.ttf",
            "C:/Windows/Fonts/arialbd.ttf",
            "C:/Windows/Fonts/calibrib.ttf",
        ]
        if bold
        else [
            "C:/Windows/Fonts/segoeui.ttf",
            "C:/Windows/Fonts/arial.ttf",
            "C:/Windows/Fonts/calibri.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def _apply_motion_blur(img_bgr: np.ndarray, ksize: int = 7) -> np.ndarray:
    kernel = np.zeros((ksize, ksize), dtype=np.float32)
    kernel[int((ksize - 1) / 2), :] = np.ones(ksize, dtype=np.float32)
    kernel /= ksize
    return cv2.filter2D(img_bgr, -1, kernel)


def _apply_stamp_overlap(img_bgr: np.ndarray, bbox: tuple[int, int, int, int]) -> np.ndarray:
    overlay = img_bgr.copy()
    x1, y1, x2, y2 = bbox
    cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
    cv2.circle(overlay, (cx, cy), 44, (40, 40, 200), 4)
    cv2.rectangle(overlay, (cx - 56, cy - 16), (cx + 56, cy + 16), (40, 40, 200), -1)
    cv2.putText(
        overlay,
        "PAID",
        (cx - 32, cy + 8),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.75,
        (255, 255, 255),
        2,
        cv2.LINE_AA,
    )
    return cv2.addWeighted(overlay, 0.55, img_bgr, 0.45, 0)


def _apply_rotation(img_bgr: np.ndarray, angle: float = 1.8) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    mat = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    return cv2.warpAffine(img_bgr, mat, (w, h), borderValue=(250, 249, 246))


def render_document_image(
    manifest: dict[str, Any],
    out_path: Path,
    template_variant: int = 0,
) -> dict[str, tuple[int, int, int, int]]:
    """Render an invoice or purchase order PNG and return exact pixel bounding boxes."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    printed = manifest["printed_values"]
    doc_type = manifest["doc_type"]
    corruption = manifest.get("corruption", "none")
    corrupted_field = manifest.get("corrupted_field")

    bg_color = (255, 255, 255) if template_variant % 2 == 0 else (251, 250, 247)
    accent = (15, 23, 42) if template_variant % 2 == 0 else (30, 58, 95)
    img = Image.new("RGB", (IMG_W, IMG_H), bg_color)
    draw = ImageDraw.Draw(img)

    f_title = _load_font(24, bold=True)
    f_h2 = _load_font(16, bold=True)
    f_body = _load_font(14, bold=False)
    f_bold = _load_font(14, bold=True)
    f_small = _load_font(12, bold=False)

    # Header bar
    draw.rectangle([48, 44, IMG_W - 48, 128], fill=accent)
    title_text = "TAX INVOICE (GST)" if doc_type == "gst_invoice" else "PURCHASE ORDER"
    draw.text((70, 64), title_text, fill=(255, 255, 255), font=f_title)
    draw.text((70, 96), f"Vendor: {printed['vendor_name']}", fill=(215, 224, 234), font=f_small)
    draw.text((IMG_W - 260, 66), f"No: {printed['invoice_number']}", fill=(255, 255, 255), font=f_bold)
    draw.text((IMG_W - 260, 92), f"Date: {printed['date']}", fill=(215, 224, 234), font=f_small)

    # Metadata block
    draw.rectangle([48, 148, IMG_W - 48, 220], outline=(220, 224, 230), width=1)
    draw.text((68, 162), f"GSTIN: {printed.get('gstin', '29ABCDE1234F1Z5')}", fill=(30, 41, 59), font=f_body)
    draw.text((68, 188), f"Document ID: {manifest['doc_id']}  |  Split: {manifest['split']}", fill=(100, 116, 139), font=f_small)

    # Table header
    y = 250
    draw.rectangle([48, y, IMG_W - 48, y + 36], fill=(241, 245, 249))
    draw.text((64, y + 10), "Description", fill=(15, 23, 42), font=f_bold)
    draw.text((400, y + 10), "Qty", fill=(15, 23, 42), font=f_bold)
    draw.text((510, y + 10), "Unit Price", fill=(15, 23, 42), font=f_bold)
    draw.text((670, y + 10), "Amount", fill=(15, 23, 42), font=f_bold)

    bboxes: dict[str, tuple[int, int, int, int]] = {}
    y += 46

    for idx, item in enumerate(printed["line_items"]):
        draw.text((64, y + 4), item["description"][:38], fill=(30, 41, 59), font=f_body)

        qty_str = str(int(item["quantity"]) if float(item["quantity"]).is_integer() else item["quantity"])
        up_str = format_inr(item["unit_price"])
        lt_str = format_inr(item["line_total"])

        draw.text((400, y + 4), qty_str, fill=(15, 23, 42), font=f_body)
        bboxes[f"line_{idx}_quantity"] = (392, y - 2, 468, y + 28)

        draw.text((510, y + 4), up_str, fill=(15, 23, 42), font=f_body)
        bboxes[f"line_{idx}_unit_price"] = (502, y - 2, 632, y + 28)

        draw.text((670, y + 4), lt_str, fill=(15, 23, 42), font=f_body)
        bboxes[f"line_{idx}_total"] = (662, y - 2, 786, y + 28)

        draw.line([(48, y + 34), (IMG_W - 48, y + 34)], fill=(229, 231, 235), width=1)
        y += 44

    # Summary section
    sum_y = max(y + 40, 560)
    draw.rectangle([450, sum_y, IMG_W - 48, sum_y + 210], outline=(203, 213, 225), width=1)

    rows = [
        ("subtotal", "Subtotal", format_inr(printed["subtotal"])),
        ("gst_amount", f"GST ({int(round(printed.get('tax_rate', 0.18) * 100))}%)", format_inr(printed["gst_amount"])),
        ("discount", "Discount", format_inr(printed.get("discount", 0.0))),
    ]

    cur_y = sum_y + 20
    for key, label, val_str in rows:
        draw.text((470, cur_y), label, fill=(71, 85, 105), font=f_body)
        draw.text((650, cur_y), val_str, fill=(15, 23, 42), font=f_bold)
        bboxes[key] = (642, cur_y - 4, 786, cur_y + 26)
        cur_y += 38

    draw.line([(466, cur_y), (IMG_W - 64, cur_y)], fill=(15, 23, 42), width=2)
    cur_y += 14

    draw.text((470, cur_y), "Grand Total", fill=(15, 23, 42), font=f_h2)
    total_str = "" if (corruption == "missing_info" and corrupted_field == "invoice_total") else format_inr(printed["total"])
    draw.text((650, cur_y), total_str, fill=(15, 23, 42), font=f_h2)
    bboxes["invoice_total"] = (642, cur_y - 6, 788, cur_y + 30)

    # Footer
    draw.text(
        (48, IMG_H - 70),
        "This is a computer-generated document for Pramaan-Bench verification.",
        fill=(148, 163, 184),
        font=f_small,
    )

    img_bgr = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)

    # Apply visual corruptions
    if corruption == "motion_blur":
        img_bgr = _apply_motion_blur(img_bgr, ksize=7)
    elif corruption == "stamp_overlap" and corrupted_field in bboxes:
        img_bgr = _apply_stamp_overlap(img_bgr, bboxes[corrupted_field])
    elif corruption == "rotated_scan":
        img_bgr = _apply_rotation(img_bgr, angle=1.6)

    cv2.imwrite(str(out_path), img_bgr)
    return bboxes


def build_flagship_invoice() -> dict[str, Any]:
    """Exact flagship example from the Pramaan specification."""
    gt = {
        "vendor_name": "Bharat Precision Components Pvt. Ltd.",
        "invoice_number": "INV-2026-0042",
        "date": "2026-12-20",
        "gstin": "29AABCB1234F1Z2",
        "line_items": [
            {
                "description": "Industrial Servo Controller Unit",
                "quantity": 12.0,
                "unit_price": 1000.0,
                "line_total": 12000.0,
            }
        ],
        "subtotal": 12000.0,
        "tax_rate": 0.18,
        "gst_amount": 2160.0,
        "discount": 0.0,
        "total": 14160.0,
    }
    initial = json.loads(json.dumps(gt))
    initial["total"] = 141600.0  # Silent 10x AI extraction error!

    alt_prompt = json.loads(json.dumps(gt))
    alt_prompt["total"] = 141600.0

    return {
        "doc_id": "INV-2026-0042",
        "doc_type": "gst_invoice",
        "split": "development",
        "template_variant": 0,
        "corruption": "digit_shift_10x",
        "corrupted_field": "invoice_total",
        "is_source_error": False,
        "ground_truth": gt,
        "printed_values": gt,
        "initial_extraction": initial,
        "alt_prompt_extraction": alt_prompt,
    }


def generate_pramaan_bench(base_dir: Path, total_docs: int = 90, seed: int = 42) -> list[dict[str, Any]]:
    """Generate a reproducible synthetic Pramaan-Bench dataset with PNGs and manifests."""
    rng = random.Random(seed)
    fake = Faker("en_IN")
    Faker.seed(seed)

    docs_dir = base_dir / "docs"
    docs_dir.mkdir(parents=True, exist_ok=True)
    manifests: list[dict[str, Any]] = [build_flagship_invoice()]

    corruptions = [
        "none",
        "none",
        "digit_shift_10x",
        "missing_decimal",
        "ocr_confusable",
        "motion_blur",
        "stamp_overlap",
        "rotated_scan",
        "source_math_error",
        "missing_info",
    ]

    for i in range(1, total_docs):
        doc_type = "gst_invoice" if i % 2 == 0 else "purchase_order"
        split = "development" if i < 25 else ("calibration" if i < 45 else "hidden_test")
        template_variant = 0 if split != "hidden_test" else 1
        doc_id = f"{'INV' if doc_type == 'gst_invoice' else 'PO'}-2026-{i:04d}"

        n_items = rng.randint(1, 3)
        line_items = []
        subtotal = 0.0
        for _ in range(n_items):
            qty = float(rng.randint(2, 25))
            unit_price = float(rng.choice([450, 750, 1000, 1250, 1800, 2400, 3200]))
            lt = qty * unit_price
            subtotal += lt
            line_items.append(
                {
                    "description": fake.bs().title()[:34],
                    "quantity": qty,
                    "unit_price": unit_price,
                    "line_total": lt,
                }
            )

        tax_rate = 0.18 if doc_type == "gst_invoice" else 0.12
        gst_amount = round(subtotal * tax_rate, 2)
        discount = float(rng.choice([0, 0, 500, 1000]))
        total = round(subtotal + gst_amount - discount, 2)

        gt = {
            "vendor_name": fake.company(),
            "invoice_number": doc_id,
            "date": f"2026-12-{rng.randint(1, 26):02d}",
            "gstin": f"29{fake.lexify('?????').upper()}{rng.randint(1000, 9999)}F1Z{rng.randint(1, 9)}",
            "line_items": line_items,
            "subtotal": subtotal,
            "tax_rate": tax_rate,
            "gst_amount": gst_amount,
            "discount": discount,
            "total": total,
        }

        corruption = corruptions[i % len(corruptions)]
        printed = json.loads(json.dumps(gt))
        initial = json.loads(json.dumps(gt))
        alt_prompt = json.loads(json.dumps(gt))
        corrupted_field: str | None = None
        is_source_error = False

        if corruption == "digit_shift_10x":
            corrupted_field = "invoice_total"
            initial["total"] = total * 10
            alt_prompt["total"] = total * 10
        elif corruption == "missing_decimal":
            corrupted_field = "gst_amount"
            initial["gst_amount"] = gst_amount * 100
        elif corruption == "ocr_confusable":
            corrupted_field = "subtotal"
            # Simulate O/0 or 8/B confusion increasing subtotal by 1000 or 100
            initial["subtotal"] = subtotal + 1000.0
        elif corruption == "motion_blur":
            corrupted_field = "invoice_total"
            initial["total"] = total + 900.0
        elif corruption == "stamp_overlap":
            corrupted_field = "invoice_total"
            initial["total"] = total + 2000.0
        elif corruption == "rotated_scan":
            corrupted_field = "gst_amount"
            initial["gst_amount"] = gst_amount + 180.0
        elif corruption == "source_math_error":
            corrupted_field = "invoice_total"
            is_source_error = True
            # Source document itself has an arithmetic mistake printed on paper
            printed["total"] = total + 1500.0
            gt["total"] = total + 1500.0  # Ground truth extraction is the printed value!
            initial["total"] = total + 1500.0
            alt_prompt["total"] = total + 1500.0
        elif corruption == "missing_info":
            corrupted_field = "invoice_total"
            initial["total"] = None
            alt_prompt["total"] = None

        manifests.append(
            {
                "doc_id": doc_id,
                "doc_type": doc_type,
                "split": split,
                "template_variant": template_variant,
                "corruption": corruption,
                "corrupted_field": corrupted_field,
                "is_source_error": is_source_error,
                "ground_truth": gt,
                "printed_values": printed,
                "initial_extraction": initial,
                "alt_prompt_extraction": alt_prompt,
            }
        )

    for m in manifests:
        img_path = docs_dir / f"{m['doc_id']}.png"
        bboxes = render_document_image(m, img_path, template_variant=m["template_variant"])
        m["field_bboxes"] = {k: list(v) for k, v in bboxes.items()}

    manifest_path = base_dir / "manifests.json"
    manifest_path.write_text(json.dumps(manifests, indent=2), encoding="utf-8")
    return manifests
