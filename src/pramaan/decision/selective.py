from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

import cv2
import numpy as np

from pramaan.extraction.schema import FieldChecks, SelectiveDecisionLabel


@dataclass
class CalibrationConfig:
    accept_max_risk: float = 0.25
    abstain_min_risk: float = 0.65


@dataclass
class SelectiveFeatureConfig:
    sharp_threshold: float
    max_sharpness_risk: float
    high_value_threshold: float
    high_value_risk: float


def compute_crop_sharpness_risk(
    image_path: Path | None,
    bbox: tuple[int, int, int, int] | None,
    sharp_threshold: float,
    max_risk: float,
) -> float:
    """
    Independent visual quality signal: normalized Laplacian variance on the field crop.
    Returns risk in [0.0, max_risk].
    """
    if image_path is None or bbox is None or not image_path.exists():
        return 0.0
    img = cv2.imread(str(image_path), cv2.IMREAD_GRAYSCALE)
    if img is None:
        return 0.0
    h, w = img.shape[:2]
    x1, y1, x2, y2 = bbox
    cx1, cy1 = max(0, x1), max(0, y1)
    cx2, cy2 = min(w, x2), min(h, y2)
    if cx2 <= cx1 or cy2 <= cy1:
        return 0.0
    crop = img[cy1:cy2, cx1:cx2]
    lap_var = float(cv2.Laplacian(crop, cv2.CV_64F).var())
    if lap_var >= sharp_threshold:
        return 0.0
    ratio = max(0.0, min(1.0, (sharp_threshold - lap_var) / sharp_threshold))
    return round(max_risk * ratio, 4)


def compute_format_plausibility_risk(
    field_name: str,
    value: Any,
    high_value_threshold: float,
    high_value_risk: float,
) -> float:
    """Independent format plausibility signal beyond strict schema validity."""
    if value is None:
        return 0.25
    if field_name in ("subtotal", "tax_amount", "total") and isinstance(value, (int, float)):
        if float(value) > high_value_threshold:
            return high_value_risk
    return 0.0


def compute_field_risk(
    checks: FieldChecks,
    model_confidence: float = 0.95,
    model_abstained: bool = False,
    crop_sharpness_risk: float = 0.0,
    format_plausibility_risk: float = 0.0,
) -> float:
    """
    Compute field risk in [0.0, 1.0] combining hard-rule outcomes and independent signals.
    """
    if model_abstained or not checks.required_present:
        return 0.95

    risk = 0.0
    if not checks.arithmetic:
        risk += 0.50
    if not checks.tax_rate:
        risk += 0.35
    if not checks.gstin or not checks.date_order or not checks.duplicate_conflict:
        risk += 0.35
    if not checks.decimal_sanity or not checks.schema_valid:
        risk += 0.30

    conf_clamped = max(0.0, min(1.0, model_confidence))
    risk += (1.0 - conf_clamped) * 0.45
    risk += crop_sharpness_risk
    risk += format_plausibility_risk
    return round(min(1.0, max(0.0, risk)), 4)


def make_selective_decision(
    checks: FieldChecks,
    risk_score: float,
    model_abstained: bool = False,
    cfg: CalibrationConfig | None = None,
) -> SelectiveDecisionLabel:
    """Non-negotiable hard constraint: any field failing a hard rule can NEVER be ACCEPT."""
    c = cfg or CalibrationConfig()
    if model_abstained or not checks.required_present:
        return SelectiveDecisionLabel.ABSTAIN

    if not checks.all_passed:
        return (
            SelectiveDecisionLabel.ABSTAIN
            if risk_score >= c.abstain_min_risk
            else SelectiveDecisionLabel.REVIEW
        )

    if risk_score <= c.accept_max_risk:
        return SelectiveDecisionLabel.ACCEPT
    if risk_score >= c.abstain_min_risk:
        return SelectiveDecisionLabel.ABSTAIN
    return SelectiveDecisionLabel.REVIEW


def calibrate_thresholds(
    calibration_pages: Iterable[list[tuple[float, bool, bool]]],
    target_accepted_acc: float = 0.98,
    target_ser: float = 0.02,
    n_bootstrap: int = 1000,
    seed: int = 20261226,
) -> tuple[CalibrationConfig, list[dict[str, float]], dict[str, float]]:
    """
    Sweep accept_max_risk on the CALIBRATION split only.
    Computes page-level bootstrap 95% CI (n_bootstrap resamples) on calibration SER at each t,
    and selects the largest t such that ser_ci_high <= target_ser * 100.
    """
    pages = list(calibration_pages)
    n_pages = len(pages)
    if n_pages == 0:
        return CalibrationConfig(), [], {}

    total_fields = sum(len(p) for p in pages)
    rng = np.random.default_rng(seed)
    boot_indices = rng.integers(0, n_pages, size=(n_bootstrap, n_pages))

    curve: list[dict[str, float]] = []
    best_entry: dict[str, float] | None = None

    for thresh in [round(x * 0.05, 2) for x in range(1, 20)]:
        page_acc_counts = []
        page_err_counts = []
        for p in pages:
            acc_p = [ok for r, rules_ok, ok in p if rules_ok and r <= thresh]
            page_acc_counts.append(len(acc_p))
            page_err_counts.append(sum(1 for ok in acc_p if not ok))

        tot_acc = sum(page_acc_counts)
        tot_err = sum(page_err_counts)
        cov_pct = (tot_acc / total_fields * 100.0) if total_fields else 0.0
        ser_pct = (tot_err / tot_acc * 100.0) if tot_acc else 0.0
        acc_pct = 100.0 - ser_pct

        if tot_err < 10:
            from pramaan.eval.metrics import clopper_pearson_ci

            cp = clopper_pearson_ci(tot_err, tot_acc)
            ci_low = round(cp[0] * 100.0, 2)
            ci_high = round(cp[1] * 100.0, 2)
            ci_method = "clopper_pearson"
        else:
            # Page-level bootstrap 95% CI on SER
            acc_arr = np.array(page_acc_counts, dtype=np.float64)
            err_arr = np.array(page_err_counts, dtype=np.float64)
            boot_acc = acc_arr[boot_indices].sum(axis=1)
            boot_err = err_arr[boot_indices].sum(axis=1)
            with np.errstate(divide="ignore", invalid="ignore"):
                boot_ser = np.where(boot_acc > 0, (boot_err / boot_acc) * 100.0, 0.0)
            ci_low = round(float(np.percentile(boot_ser, 2.5)), 2)
            ci_high = round(float(np.percentile(boot_ser, 97.5)), 2)
            ci_method = "bootstrap"

        entry = {
            "threshold": thresh,
            "coverage": round(cov_pct, 2),
            "accepted_accuracy": round(acc_pct, 2),
            "silent_error_rate": round(ser_pct, 2),
            "ser_ci_low": ci_low,
            "ser_ci_high": ci_high,
            "ci_method": ci_method,
        }
        curve.append(entry)

        if (
            ci_high <= target_ser * 100.0
            and acc_pct >= target_accepted_acc * 100.0
        ):
            best_entry = entry

    if best_entry is None:
        best_entry = curve[0]

    selected_block = {
        "threshold": best_entry["threshold"],
        "ser_point": best_entry["silent_error_rate"],
        "ser_ci_low": best_entry["ser_ci_low"],
        "ser_ci_high": best_entry["ser_ci_high"],
        "ci_method": best_entry["ci_method"],
        "coverage": best_entry["coverage"],
    }
    return CalibrationConfig(accept_max_risk=best_entry["threshold"], abstain_min_risk=0.65), curve, selected_block
