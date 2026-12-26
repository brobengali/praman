from __future__ import annotations

from enum import Enum
from typing import Any, Literal
from pydantic import BaseModel, Field


class SelectiveDecisionLabel(str, Enum):
    ACCEPT = "ACCEPT"
    REVIEW = "REVIEW"
    ABSTAIN = "ABSTAIN"


class FieldStatus(str, Enum):
    ACCEPTED = "ACCEPTED"
    CORRECTED = "CORRECTED"
    REVIEW = "REVIEW"
    ABSTAINED = "ABSTAINED"
    SOURCE_DISCREPANCY = "SOURCE_DISCREPANCY"


class Evidence(BaseModel):
    page: int = 1
    bbox: tuple[int, int, int, int] | None = None
    bbox_note: str | None = None


class FieldChecks(BaseModel):
    required_present: bool = True
    schema_valid: bool = True
    arithmetic: bool = True
    tax_rate: bool = True
    gstin: bool = True
    date_order: bool = True
    duplicate_conflict: bool = True
    decimal_sanity: bool = True
    cross_field: bool = True

    @property
    def all_passed(self) -> bool:
        return (
            self.required_present
            and self.schema_valid
            and self.arithmetic
            and self.tax_rate
            and self.gstin
            and self.date_order
            and self.duplicate_conflict
            and self.decimal_sanity
            and self.cross_field
        )


class EvidenceField(BaseModel):
    field: str
    initial_value: Any
    verified_value: Any
    status: FieldStatus
    decision: SelectiveDecisionLabel
    risk_score: float = Field(ge=0.0, le=1.0)
    checks: FieldChecks
    evidence: Evidence
    retry_count: int = 0
    notes: list[str] = Field(default_factory=list)


class LineItem(BaseModel):
    description: str
    quantity: float | None = None
    unit_price: float | None = None
    line_total: float | None = None


class DocumentExtraction(BaseModel):
    doc_id: str
    doc_type: Literal["invoice", "purchase_order"]
    vendor_name: str | None = None
    gstin: str | None = None
    document_number: str | None = None
    issue_date: str | None = None
    due_date: str | None = None
    currency: str = "INR"
    line_items: list[LineItem] = Field(default_factory=list)
    subtotal: float | None = None
    tax_rate: float | None = 0.18
    tax_amount: float | None = None
    discount: float | None = 0.0
    total: float | None = None
    # Optional duplicate readings from the document (e.g. header vs footer total)
    duplicate_candidates: dict[str, list[Any]] = Field(default_factory=dict)
    # Optional bounding boxes [x1, y1, x2, y2] if grounded by layout/manifest
    field_bboxes: dict[str, tuple[int, int, int, int]] = Field(default_factory=dict)
    # Model-level confidence & abstention markers
    model_abstained_fields: list[str] = Field(default_factory=list)
    field_confidences: dict[str, float] = Field(default_factory=dict)
    raw_output: str = ""
    is_mock: bool = False


class RetryEvent(BaseModel):
    field: str
    retry_triggered: bool
    retry_trigger_reason: Literal[
        "low_confidence",
        "model_abstained",
        "cross_field_conflict",
        "hard_rule_soft_warn",
    ]
    retry_resolved: bool
    retry_calls: int = 1


class CorrectionEvent(BaseModel):
    field: str
    before_value: Any
    after_value: Any
    correction_source: Literal[
        "targeted_retry",
        "hard_rule_correction",
        "source_inconsistency_handling",
        "other",
    ]


class DocumentVerificationResult(BaseModel):
    doc_id: str
    doc_type: Literal["invoice", "purchase_order"]
    split: str
    mode: str
    is_mock: bool
    document_decision: SelectiveDecisionLabel
    overall_risk: float = Field(ge=0.0, le=1.0)
    patram_calls: int
    latency_ms: float
    fields: list[EvidenceField]
    violated_constraints: list[str] = Field(default_factory=list)
    implicated_fields: list[str] = Field(default_factory=list)
    retry_events: list[RetryEvent] = Field(default_factory=list)
    correction_events: list[CorrectionEvent] = Field(default_factory=list)
