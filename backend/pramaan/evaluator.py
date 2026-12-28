from __future__ import annotations

from pathlib import Path
from typing import Any

from .patram_adapter import BenchmarkPatramAdapter
from .pipeline import PipelineMode, run_verification_pipeline
from .schemas import FieldStatus
from .selective_predictor import RiskThresholds


def _gt_value_for_field(gt: dict[str, Any], field_name: str) -> float | None:
    if field_name == "invoice_total":
        return float(gt["total"])
    if field_name in ("subtotal", "gst_amount", "discount"):
        return float(gt.get(field_name, 0.0))
    if field_name.startswith("line_"):
        parts = field_name.split("_")
        idx = int(parts[1])
        sub = "_".join(parts[2:])
        key = "line_total" if sub == "total" else sub
        if idx < len(gt.get("line_items", [])):
            return float(gt["line_items"][idx][key])
    return None


def evaluate_mode(
    manifests: list[dict[str, Any]],
    data_dir: Path,
    mode: PipelineMode,
    thresholds: RiskThresholds | None = None,
) -> dict[str, Any]:
    total_fields = 0
    correct_fields = 0
    accepted_fields = 0
    incorrect_accepted = 0
    initially_wrong_fields = 0
    detected_or_corrected = 0
    originally_correct_fields = 0
    false_corrections = 0
    attempted_corrections = 0
    successful_corrections = 0
    total_calls = 0
    total_latency = 0.0

    risk_outcomes: list[tuple[float, bool]] = []

    for m in manifests:
        doc_id = m["doc_id"]
        img_path = data_dir / "docs" / f"{doc_id}.png"
        adapter = BenchmarkPatramAdapter(m)
        res = run_verification_pipeline(
            doc_id=doc_id,
            image_path=img_path,
            client=adapter,
            mode=mode,
            crops_dir=data_dir / "crops" if mode == "B4" else None,
            thresholds=thresholds,
        )
        total_calls += res.inference_calls
        total_latency += res.latency_ms
        gt = m["ground_truth"]

        for f in res.fields:
            gt_val = _gt_value_for_field(gt, f.field)
            if gt_val is None:
                continue

            total_fields += 1
            init_ok = isinstance(f.initial_value, (int, float)) and abs(float(f.initial_value) - gt_val) <= 1.0
            final_ok = isinstance(f.verified_value, (int, float)) and abs(float(f.verified_value) - gt_val) <= 1.0

            if final_ok:
                correct_fields += 1
            if f.status == FieldStatus.CORRECTED:
                attempted_corrections += 1
                if final_ok:
                    successful_corrections += 1
            if init_ok:
                originally_correct_fields += 1
                if not final_ok:
                    false_corrections += 1
            else:
                initially_wrong_fields += 1
                if final_ok or f.status in (FieldStatus.ABSTAINED, FieldStatus.SOURCE_DISCREPANCY):
                    detected_or_corrected += 1

            is_accepted = f.status in (FieldStatus.ACCEPTED, FieldStatus.CORRECTED, FieldStatus.UNVERIFIED)
            if is_accepted:
                accepted_fields += 1
                if not final_ok:
                    incorrect_accepted += 1

            risk_outcomes.append((f.risk_score, final_ok))

    ser = (incorrect_accepted / accepted_fields * 100.0) if accepted_fields else 0.0
    coverage = (accepted_fields / total_fields * 100.0) if total_fields else 0.0
    field_acc = (correct_fields / total_fields * 100.0) if total_fields else 0.0
    accepted_acc = ((accepted_fields - incorrect_accepted) / accepted_fields * 100.0) if accepted_fields else 100.0
    recall = (detected_or_corrected / initially_wrong_fields * 100.0) if initially_wrong_fields else 100.0
    false_corr = (false_corrections / originally_correct_fields * 100.0) if originally_correct_fields else 0.0
    avg_calls = total_calls / len(manifests) if manifests else 0.0
    avg_latency = total_latency / len(manifests) if manifests else 0.0

    return {
        "mode": mode,
        "documents": len(manifests),
        "total_fields": total_fields,
        "field_accuracy": round(field_acc, 2),
        "silent_error_rate": round(ser, 2),
        "automatic_coverage": round(coverage, 2),
        "accepted_field_accuracy": round(accepted_acc, 2),
        "error_detection_recall": round(recall, 2),
        "false_correction_rate": round(false_corr, 2),
        "successful_corrections": successful_corrections,
        "attempted_corrections": attempted_corrections,
        "avg_inference_calls": round(avg_calls, 2),
        "avg_latency_ms": round(avg_latency, 2),
        "_risk_outcomes": risk_outcomes,
    }


def run_full_benchmark_suite(
    manifests: list[dict[str, Any]],
    data_dir: Path,
    split: str | None = None,
) -> dict[str, Any]:
    subset = [m for m in manifests if split is None or m["split"] == split]
    modes: list[PipelineMode] = ["B0", "B1", "B2", "B3", "B4"]
    results = []
    b0_ser = None
    b4_risk_outcomes: list[tuple[float, bool]] = []

    for mode in modes:
        metrics = evaluate_mode(subset, data_dir, mode)
        risk_outcomes = metrics.pop("_risk_outcomes")
        if mode == "B0":
            b0_ser = metrics["silent_error_rate"]
        if mode == "B4":
            b4_risk_outcomes = risk_outcomes
        results.append(metrics)

    # Compute Silent Error Reduction relative to B0
    for r in results:
        if b0_ser and b0_ser > 0:
            reduction = ((b0_ser - r["silent_error_rate"]) / b0_ser) * 100.0
            r["silent_error_reduction"] = round(max(0.0, reduction), 2)
        else:
            r["silent_error_reduction"] = 0.0

    # Risk vs Coverage curve for B4
    risk_curve = []
    if b4_risk_outcomes:
        total = len(b4_risk_outcomes)
        for thresh in [0.10, 0.15, 0.20, 0.25, 0.35, 0.50, 0.65, 0.80, 0.95]:
            accepted = [(r, ok) for r, ok in b4_risk_outcomes if r <= thresh]
            cov = (len(accepted) / total) * 100.0
            err = (sum(1 for _, ok in accepted if not ok) / len(accepted) * 100.0) if accepted else 0.0
            risk_curve.append(
                {
                    "threshold": thresh,
                    "coverage": round(cov, 2),
                    "silent_error_rate": round(err, 2),
                }
            )

    split_counts = {
        "all": len(manifests),
        "development": sum(1 for m in manifests if m.get("split") == "development"),
        "calibration": sum(1 for m in manifests if m.get("split") == "calibration"),
        "hidden_test": sum(1 for m in manifests if m.get("split") == "hidden_test"),
    }
    return {
        "split": split or "all",
        "document_count": len(subset),
        "total_dataset_documents": len(manifests),
        "split_counts": split_counts,
        "dataset_type": "synthetic_stress_bench",
        "execution_mode": "synthetic",
        "baselines": results,
        "risk_coverage_curve": risk_curve,
    }
