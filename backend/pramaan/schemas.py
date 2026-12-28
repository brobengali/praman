from __future__ import annotations

from enum import Enum
from typing import Any, Literal
from pydantic import BaseModel, Field


class VerificationDecision(str, Enum):
    ACCEPT = "ACCEPT"
    RETRY = "RETRY"
    ABSTAIN = "ABSTAIN"


class FieldStatus(str, Enum):
    ACCEPTED = "ACCEPTED"
    CORRECTED = "CORRECTED"
    ABSTAINED = "ABSTAINED"
    SOURCE_DISCREPANCY = "SOURCE_DISCREPANCY"
    UNVERIFIED = "UNVERIFIED"


class BoundingBox(BaseModel):
    page: int = 1
    # [x1, y1, x2, y2] in pixel coordinates of the rendered document image
    bbox: tuple[int, int, int, int]


class FieldChecks(BaseModel):
    arithmetic: bool | None = True
    visual_consistency: bool | None = True
    cross_field: bool | None = True


class CounterfactualReading(BaseModel):
    variant: Literal["original", "cropped", "contrast_enhanced", "upscaled_2x", "alt_prompt"]
    raw_text: str
    parsed_value: Any
    confidence: float = Field(ge=0.0, le=1.0)
    image_url: str | None = None
    image_data_url: str | None = None


class EvidenceBackedField(BaseModel):
    field: str
    label: str
    initial_value: Any
    verified_value: Any
    display_initial: str
    display_verified: str
    status: FieldStatus
    checks: FieldChecks
    evidence: BoundingBox | None = None
    risk_score: float = Field(ge=0.0, le=1.0)
    retry_count: int = 0
    counterfactuals: list[CounterfactualReading] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)


class LineItem(BaseModel):
    description: str
    quantity: float
    unit_price: float
    line_total: float
    bbox: tuple[int, int, int, int] | None = None


class ExtractedDocument(BaseModel):
    doc_id: str
    doc_type: Literal["gst_invoice", "purchase_order"]
    vendor_name: str
    invoice_number: str
    date: str
    gstin: str | None = None
    line_items: list[LineItem] = Field(default_factory=list)
    subtotal: float | None = None
    tax_rate: float = 0.18
    gst_amount: float | None = None
    discount: float | None = 0.0
    total: float | None = None
    raw_field_texts: dict[str, str] = Field(default_factory=dict)
    field_bboxes: dict[str, tuple[int, int, int, int]] = Field(default_factory=dict)


class ConstraintNode(BaseModel):
    id: str
    label: str
    value: float | None = None
    status: Literal["valid", "violated", "suspect", "corrected"] = "valid"


class ConstraintEdge(BaseModel):
    source: str
    target: str
    relation: str
    satisfied: bool
    residual: float = 0.0


class ConstraintGraphSnapshot(BaseModel):
    nodes: list[ConstraintNode]
    edges: list[ConstraintEdge]
    violated_constraints: list[str]
    suspect_fields: list[str]


class VerificationResult(BaseModel):
    doc_id: str
    doc_type: str
    mode: str
    execution_mode: Literal["live", "recorded", "synthetic"] = "synthetic"
    decision: VerificationDecision
    overall_risk: float = Field(ge=0.0, le=1.0)
    inference_calls: int
    latency_ms: float
    image_url: str
    fields: list[EvidenceBackedField]
    constraint_graph: ConstraintGraphSnapshot
    trace: list[str]
