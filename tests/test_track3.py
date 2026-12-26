from __future__ import annotations

import json
from pathlib import Path

from pramaan.data.generate_synth import _valid_gstin, generate_pramaan_stress
from pramaan.decision.selective import CalibrationConfig, compute_field_risk, make_selective_decision
from pramaan.eval.ablations import run_single_document
from pramaan.extraction.schema import DocumentExtraction, FieldChecks, LineItem, SelectiveDecisionLabel, FieldStatus
from pramaan.inference.patram_client import PatramClient
from pramaan.verification.constraints import ConstraintGraph
from pramaan.verification.rules import RuleEngine, parse_indian_number, validate_date_order, validate_gstin
import random


def test_rule_engine_indian_numbers_gstin_dates_and_duplicates() -> None:
    assert parse_indian_number("1,41,600") == 141600.0
    assert parse_indian_number("₹14,160/-") == 14160.0

    valid_gst = _valid_gstin(random.Random(1))
    assert validate_gstin(valid_gst) is True
    assert validate_gstin("29ABCDE1234F1Z0") is False  # bad checksum

    assert validate_date_order("2026-12-01", "2026-12-16") is True
    assert validate_date_order("2026-12-20", "2026-12-10") is False

    doc = DocumentExtraction(
        doc_id="TEST-001",
        doc_type="invoice",
        gstin=valid_gst,
        issue_date="2026-12-10",
        due_date="2026-12-25",
        line_items=[LineItem(description="Item", quantity=12, unit_price=1000, line_total=12000)],
        subtotal=12000,
        tax_rate=0.18,
        tax_amount=2160,
        discount=0,
        total=141600,  # 10x error
        duplicate_candidates={"subtotal": [12000, 12500]},
    )
    checks = RuleEngine().evaluate_document(doc)
    assert checks["total"].arithmetic is False
    assert checks["subtotal"].duplicate_conflict is False
    assert checks["gstin"].gstin is True


def test_hard_rule_never_accepts_even_with_high_confidence() -> None:
    fc = FieldChecks(arithmetic=False)
    risk = compute_field_risk(fc, model_confidence=0.99, model_abstained=False)
    decision = make_selective_decision(fc, risk, model_abstained=False, cfg=CalibrationConfig(accept_max_risk=0.90))
    assert decision != SelectiveDecisionLabel.ACCEPT


def test_patram_client_cache_and_smoke(tmp_path: Path) -> None:
    img = tmp_path / "smoke.png"
    img.write_bytes(b"fake-png-bytes")
    client = PatramClient(
        cache_dir=tmp_path / "cache",
        raw_log_path=tmp_path / "calls.jsonl",
        mock_mode=True,
    )
    r1 = client.predict(img, "Extract JSON", doc_id="SMOKE-1")
    r2 = client.predict(img, "Extract JSON", doc_id="SMOKE-1")
    assert r1.is_mock is True
    assert r1.abstained is True
    assert r1.cache_hit is False
    assert r2.cache_hit is True
    assert (tmp_path / "calls.jsonl").exists()


def test_pipeline_corrects_missing_decimal_and_flags_source_inconsistency(tmp_path: Path) -> None:
    manifest = generate_pramaan_stress(out_dir=tmp_path / "stress", total_pages=18, seed=7)
    records = manifest["records"]
    client = PatramClient(
        cache_dir=tmp_path / "cache",
        raw_log_path=tmp_path / "calls.jsonl",
        mock_mode=True,
    )
    for r in records:
        client.register_mock_fixture(r["doc_id"], r["mock_fixture"])

    rules = RuleEngine()
    cg = ConstraintGraph()
    cfg = CalibrationConfig()
    crops = tmp_path / "crops"

    # Index 0 is flagship missing_decimal (14160 -> 141600)
    res_dec = run_single_document(records[0], client, "B4", rules, cg, cfg, crops)
    tot = next(f for f in res_dec.fields if f.field == "total")
    assert tot.status == FieldStatus.CORRECTED
    assert tot.decision == SelectiveDecisionLabel.ACCEPT
    assert tot.verified_value == 14160.0

    # Source inconsistency must NOT be silently corrected
    src_rec = next(r for r in records if r["corruption"] == "source_inconsistency")
    res_src = run_single_document(src_rec, client, "B4", rules, cg, cfg, crops)
    tot_src = next(f for f in res_src.fields if f.field == "total")
    assert tot_src.status == FieldStatus.SOURCE_DISCREPANCY
    assert tot_src.decision == SelectiveDecisionLabel.REVIEW
    assert tot_src.verified_value == src_rec["printed_values"]["total"]

    # Stamp occlusion must ABSTAIN
    stamp_rec = next(r for r in records if r["corruption"] == "stamp_occlusion")
    res_stamp = run_single_document(stamp_rec, client, "B4", rules, cg, cfg, crops)
    tot_stamp = next(f for f in res_stamp.fields if f.field == "total")
    assert tot_stamp.decision == SelectiveDecisionLabel.ABSTAIN


def test_real_mode_requires_hf_token_and_sharpness_proxy(monkeypatch, tmp_path: Path) -> None:
    import pytest
    from pramaan.decision.selective import compute_crop_sharpness_risk

    monkeypatch.delenv("HF_TOKEN", raising=False)
    monkeypatch.setenv("MOCK_PATRAM", "0")
    with pytest.raises(RuntimeError, match="HF_TOKEN"):
        PatramClient(cache_dir=tmp_path / "c", raw_log_path=tmp_path / "l.jsonl")

    manifest = generate_pramaan_stress(out_dir=tmp_path / "s", total_pages=8, seed=9)
    clean_rec = next(r for r in manifest["records"] if r["corruption"] == "clean")
    blur_rec = next(r for r in manifest["records"] if r["corruption"] == "blurry_scan")
    sharp_risk = compute_crop_sharpness_risk(
        Path(clean_rec["image_path"]),
        tuple(clean_rec["field_bboxes"]["tax_amount"]),
        sharp_threshold=250.0,
        max_risk=0.35,
    )
    blur_risk = compute_crop_sharpness_risk(
        Path(blur_rec["image_path"]),
        tuple(blur_rec["field_bboxes"]["tax_amount"]),
        sharp_threshold=250.0,
        max_risk=0.35,
    )
    assert sharp_risk == 0.0
    assert blur_risk > 0.25
