from __future__ import annotations

from dataclasses import dataclass
from .schemas import VerificationDecision


@dataclass
class RiskThresholds:
    accept_max_risk: float = 0.25
    abstain_min_risk: float = 0.60


def compute_field_risk(
    arithmetic_ok: bool,
    visual_agreement: float,
    cross_field_ok: bool,
    has_ocr_confusable: bool = False,
    was_corrected: bool = False,
    missing_value: bool = False,
) -> float:
    """Compute calibrated risk score in [0.0, 1.0] for an extracted field."""
    if missing_value:
        return 0.95

    risk = 0.0
    if not arithmetic_ok:
        risk += 0.45
    if not cross_field_ok:
        risk += 0.20

    # Visual disagreement increases risk proportionally
    risk += (1.0 - max(0.0, min(1.0, visual_agreement))) * 0.40

    if has_ocr_confusable:
        risk += 0.12

    # If the value was corrected and now satisfies all checks, residual risk drops
    if was_corrected and arithmetic_ok and cross_field_ok and visual_agreement >= 0.6:
        risk = min(risk, 0.18)

    return round(min(1.0, max(0.0, risk)), 3)


def decide_action(risk: float, thresholds: RiskThresholds | None = None) -> VerificationDecision:
    t = thresholds or RiskThresholds()
    if risk <= t.accept_max_risk:
        return VerificationDecision.ACCEPT
    if risk >= t.abstain_min_risk:
        return VerificationDecision.ABSTAIN
    return VerificationDecision.RETRY
