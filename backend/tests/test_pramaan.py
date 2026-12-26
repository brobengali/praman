from __future__ import annotations

from pathlib import Path
import pytest

from backend.pramaan.benchmark_gen import build_flagship_invoice, generate_pramaan_bench
from backend.pramaan.constraint_graph import evaluate_constraint_graph
from backend.pramaan.indian_numbers import format_inr, parse_indian_number
from backend.pramaan.patram_adapter import BenchmarkPatramAdapter
from backend.pramaan.pipeline import run_verification_pipeline
from backend.pramaan.schemas import ExtractedDocument, FieldStatus, LineItem, VerificationDecision


def test_indian_number_parsing_and_formatting() -> None:
    assert parse_indian_number("₹1,41,600") == 141600.0
    assert parse_indian_number("₹14,160/-") == 14160.0
    assert parse_indian_number("14,I6O", repair_ocr_confusables=True) == 14160.0
    assert format_inr(14160) == "₹14,160"
    assert format_inr(141600) == "₹1,41,600"


def test_constraint_graph_localizes_invoice_total() -> None:
    doc = ExtractedDocument(
        doc_id="INV-2026-0042",
        doc_type="gst_invoice",
        vendor_name="Bharat Precision",
        invoice_number="INV-2026-0042",
        date="2026-12-20",
        line_items=[
            LineItem(description="Servo", quantity=12, unit_price=1000, line_total=12000),
        ],
        subtotal=12000,
        tax_rate=0.18,
        gst_amount=2160,
        discount=0,
        total=141600,  # 10x silent error
    )
    outcome = evaluate_constraint_graph(doc)
    assert "Subtotal + GST - Discount = Total" in outcome.snapshot.violated_constraints
    assert outcome.suspect_fields == ["invoice_total"]


def test_b4_corrects_flagship_invoice_while_b0_accepts_error(tmp_path: Path) -> None:
    manifests = generate_pramaan_bench(tmp_path, total_docs=12, seed=42)
    flagship = manifests[0]
    assert flagship["doc_id"] == "INV-2026-0042"
    img_path = tmp_path / "docs" / f"{flagship['doc_id']}.png"
    adapter = BenchmarkPatramAdapter(flagship)

    b0 = run_verification_pipeline(flagship["doc_id"], img_path, adapter, mode="B0")
    total_b0 = next(f for f in b0.fields if f.field == "invoice_total")
    assert total_b0.verified_value == 141600.0
    assert b0.decision == VerificationDecision.ACCEPT

    b4 = run_verification_pipeline(
        flagship["doc_id"],
        img_path,
        adapter,
        mode="B4",
        crops_dir=tmp_path / "crops",
    )
    total_b4 = next(f for f in b4.fields if f.field == "invoice_total")
    assert total_b4.initial_value == 141600.0
    assert total_b4.verified_value == 14160.0
    assert total_b4.status == FieldStatus.CORRECTED
    assert b4.decision == VerificationDecision.ACCEPT
    assert not b4.constraint_graph.violated_constraints


def test_source_math_error_preserves_printed_value_and_abstains(tmp_path: Path) -> None:
    manifests = generate_pramaan_bench(tmp_path, total_docs=12, seed=42)
    src_err = next(m for m in manifests if m["corruption"] == "source_math_error")
    img_path = tmp_path / "docs" / f"{src_err['doc_id']}.png"
    adapter = BenchmarkPatramAdapter(src_err)

    b4 = run_verification_pipeline(
        src_err["doc_id"],
        img_path,
        adapter,
        mode="B4",
        crops_dir=tmp_path / "crops",
    )
    total_b4 = next(f for f in b4.fields if f.field == "invoice_total")
    assert total_b4.status == FieldStatus.SOURCE_DISCREPANCY
    assert total_b4.verified_value == src_err["printed_values"]["total"]
    assert b4.decision == VerificationDecision.ABSTAIN
