from __future__ import annotations

from pathlib import Path
import cv2
import numpy as np
from PIL import Image


def generate_counterfactual_crops(
    image_path: Path,
    bbox: tuple[int, int, int, int],
    out_dir: Path,
    prefix: str,
    pad: int = 18,
) -> dict[str, Path]:
    """Create cropped, contrast-enhanced (CLAHE + unsharp), and 2x upscaled counterfactual views."""
    out_dir.mkdir(parents=True, exist_ok=True)
    img = cv2.imread(str(image_path))
    if img is None:
        raise FileNotFoundError(f"Could not load image: {image_path}")

    h, w = img.shape[:2]
    x1, y1, x2, y2 = bbox
    cx1 = max(0, x1 - pad)
    cy1 = max(0, y1 - pad)
    cx2 = min(w, x2 + pad)
    cy2 = min(h, y2 + pad)

    crop = img[cy1:cy2, cx1:cx2]
    if crop.size == 0:
        crop = img

    cropped_path = out_dir / f"{prefix}_cropped.png"
    cv2.imwrite(str(cropped_path), crop)

    # Contrast-enhanced via LAB CLAHE + mild sharpening
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB)
    l_chan, a_chan, b_chan = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(4, 4))
    cl = clahe.apply(l_chan)
    enhanced = cv2.cvtColor(cv2.merge((cl, a_chan, b_chan)), cv2.COLOR_LAB2BGR)
    blur = cv2.GaussianBlur(enhanced, (0, 0), 1.0)
    sharpened = cv2.addWeighted(enhanced, 1.4, blur, -0.4, 0)
    contrast_path = out_dir / f"{prefix}_contrast.png"
    cv2.imwrite(str(contrast_path), sharpened)

    # 2x bicubic upscale for small/blurred digits
    upscaled = cv2.resize(
        sharpened,
        (max(1, sharpened.shape[1] * 2), max(1, sharpened.shape[0] * 2)),
        interpolation=cv2.INTER_CUBIC,
    )
    upscaled_path = out_dir / f"{prefix}_upscaled2x.png"
    cv2.imwrite(str(upscaled_path), upscaled)

    return {
        "cropped": cropped_path,
        "contrast_enhanced": contrast_path,
        "upscaled_2x": upscaled_path,
    }


def compute_visual_consistency(values: list[float | None]) -> tuple[bool, float, float | None]:
    """Compute agreement ratio and consensus value across counterfactual readings."""
    valid = [v for v in values if v is not None]
    if not valid:
        return False, 0.0, None

    counts: dict[float, int] = {}
    for v in valid:
        key = round(float(v), 2)
        counts[key] = counts.get(key, 0) + 1

    best_val, best_count = max(counts.items(), key=lambda kv: kv[1])
    agreement = best_count / len(valid)
    return agreement >= 0.6, round(agreement, 3), best_val
