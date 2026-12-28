from __future__ import annotations

import argparse
import csv
import json
import os
from pathlib import Path
from typing import Any

# Ensure matplotlib has a writable cache dir on Windows
os.environ.setdefault("MPLCONFIGDIR", "outputs/.mplconfig")

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import yaml

from pramaan.data.generate_synth import generate_pramaan_stress
from pramaan.decision.selective import CalibrationConfig, SelectiveFeatureConfig, calibrate_thresholds
from pramaan.eval.ablations import AblationMode, run_single_document
from pramaan.eval.metrics import EVALUATED_FIELDS, _values_equal, compute_suite_metrics
from pramaan.inference.patram_client import PatramClient
from pramaan.verification.constraints import ConstraintGraph
from pramaan.verification.rules import RuleEngine


def _write_failure_cases(
    results: list[Any],
    manifests_by_id: dict[str, dict[str, Any]],
    out_path: Path,
) -> None:
    lines = [
        "# Pramaan-Stress Failure & Abstention Case Log (Held-Out Test Split)",
        "",
        "Generated automatically from `held_out_test` evaluation.",
        "",
    ]
    count = 0
    for res in results:
        rec = manifests_by_id[res.doc_id]
        gt = rec["ground_truth"]
        for f in res.fields:
            if f.field not in EVALUATED_FIELDS:
                continue
            gt_val = gt.get(f.field)
            is_wrong = not _values_equal(f.verified_value, gt_val)
            if is_wrong or f.decision.value != "ACCEPT":
                count += 1
                lines.append(
                    f"- **{res.doc_id}** (`{rec['corruption']}`, `{rec['label_type']}`) · "
                    f"field `{f.field}`: initial=`{f.initial_value}`, verified=`{f.verified_value}`, "
                    f"gt=`{gt_val}`, decision=`{f.decision.value}`, status=`{f.status.value}`, "
                    f"risk=`{f.risk_score}`"
                )
                if f.notes:
                    lines.append(f"  - Note: {'; '.join(f.notes)}")
        if count >= 40:
            break

    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _generate_charts(ablations: list[dict[str, Any]], rc_curve: list[dict[str, float]], charts_dir: Path) -> None:
    charts_dir.mkdir(parents=True, exist_ok=True)

    # 1. Silent Error Rate across B0-B4
    modes = [a["mode"] for a in ablations]
    sers = [a["silent_error_rate_pct"] for a in ablations]
    covs = [a["coverage_pct"] for a in ablations]

    fig, ax = plt.subplots(figsize=(7, 4), dpi=160)
    bars = ax.bar(modes, sers, color=["#64748b", "#64748b", "#0f766e", "#0f766e", "#15803d"])
    ax.set_ylabel("Silent Error Rate (%) ↓")
    ax.set_title("Silent Error Rate Across Ablations (Held-Out Test)")
    ax.grid(axis="y", linestyle="--", alpha=0.4)
    for b, val in zip(bars, sers):
        ax.text(b.get_x() + b.get_width() / 2, val + 0.15, f"{val:.2f}%", ha="center", va="bottom", fontsize=9)
    fig.tight_layout()
    fig.savefig(charts_dir / "silent_error_rate.png")
    plt.close(fig)

    # 2. Risk-Coverage Curve (Calibration Split)
    if rc_curve:
        fig, ax = plt.subplots(figsize=(7, 4), dpi=160)
        xs = [r["coverage"] for r in rc_curve]
        ys = [r["silent_error_rate"] for r in rc_curve]
        ax.plot(xs, ys, marker="o", color="#b45309", linewidth=2)
        ax.set_xlabel("Coverage (%) ↑")
        ax.set_ylabel("Silent Error Rate (%) ↓")
        ax.set_title("Risk-Coverage Curve (Calibration Split)")
        ax.grid(True, linestyle="--", alpha=0.4)
        fig.tight_layout()
        fig.savefig(charts_dir / "risk_coverage_curve.png")
        plt.close(fig)


def _run_smoke_test(cfg: dict[str, Any], records: list[dict[str, Any]]) -> None:
    import time

    dev_records = [r for r in records if r["split"] == "development"][:3]
    client = PatramClient(
        model_id=cfg["model"]["model_id"],
        device=cfg["model"]["device"],
        quantization=cfg["model"]["quantization"],
        cache_dir=cfg["model"]["cache_dir"],
        raw_log_path=cfg["model"]["raw_log_path"],
        mock_mode=False,
        max_new_tokens=cfg["model"]["max_new_tokens"],
        temperature=cfg["model"]["temperature"],
    )
    prompt = (
        "Extract invoice/PO JSON with keys: vendor_name, gstin, document_number, "
        "issue_date, due_date, line_items, subtotal, tax_rate, tax_amount, discount, total."
    )
    smoke_results = []
    for rec in dev_records:
        t0 = time.perf_counter()
        resp = client.predict(
            image_path=Path(rec["image_path"]),
            prompt=prompt,
            doc_id=rec["doc_id"],
            prompt_variant="improved",
            bypass_cache=True,
        )
        wall_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        print(f"\n=== SMOKE TEST (FRESH REAL): {rec['doc_id']} (wall_clock_ms={wall_ms}, cache_hit={resp.cache_hit}) ===")
        print("RAW_OUTPUT:", resp.raw_output)
        print("PARSED_JSON:", json.dumps(resp.parsed_json, indent=2))
        smoke_results.append(
            {
                "doc_id": rec["doc_id"],
                "wall_clock_ms": wall_ms,
                "cache_hit": resp.cache_hit,
                "is_mock": resp.is_mock,
                "execution_mode": "live",
                "raw_output": resp.raw_output,
                "parsed_json": resp.parsed_json,
            }
        )
    out_smoke = Path(cfg["outputs"]["dir"]) / "smoke_test_real.json"
    out_smoke.parent.mkdir(parents=True, exist_ok=True)
    out_smoke.write_text(json.dumps(smoke_results, indent=2), encoding="utf-8")
    print(f"\nSaved fresh real smoke-test results to {out_smoke}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Pramaan Track 3 Evaluation Suite")
    parser.add_argument("--config", type=str, default="config.yaml")
    parser.add_argument(
        "--smoke-test",
        action="store_true",
        help="Run 3 development pages with REAL Patram inference and print raw output, parsed JSON, and wall-clock time.",
    )
    args = parser.parse_args()

    cfg = yaml.safe_load(Path(args.config).read_text(encoding="utf-8"))
    data_dir = Path(cfg["dataset"]["data_dir"])
    manifest_path = data_dir / "manifest.json"
    if not manifest_path.exists():
        manifest = generate_pramaan_stress(
            out_dir=data_dir,
            total_pages=cfg["dataset"]["total_pages"],
            seed=cfg["seed"],
        )
    else:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    records = manifest["records"]
    if args.smoke_test:
        _run_smoke_test(cfg, records)
        return

    manifests_by_id = {r["doc_id"]: r for r in records}

    env_mock = os.getenv("MOCK_PATRAM")
    mock_flag = None if env_mock is not None else cfg["model"]["mock_mode"]

    client = PatramClient(
        model_id=cfg["model"]["model_id"],
        device=cfg["model"]["device"],
        quantization=cfg["model"]["quantization"],
        cache_dir=cfg["model"]["cache_dir"],
        raw_log_path=cfg["model"]["raw_log_path"],
        mock_mode=mock_flag,
        max_new_tokens=cfg["model"]["max_new_tokens"],
        temperature=cfg["model"]["temperature"],
    )
    for r in records:
        client.register_mock_fixture(r["doc_id"], r["mock_fixture"])

    sel_cfg = cfg.get("selective", {})
    sharp_cfg = sel_cfg.get("sharpness_risk", {})
    plaus_cfg = sel_cfg.get("plausibility_risk", {})
    feat_cfg = SelectiveFeatureConfig(
        sharp_threshold=float(sharp_cfg.get("sharp_threshold", 250.0)),
        max_sharpness_risk=float(sharp_cfg.get("max_risk", 0.35)),
        high_value_threshold=float(plaus_cfg.get("high_value_threshold", 1_000_000.0)),
        high_value_risk=float(plaus_cfg.get("high_value_risk", 0.12)),
    )

    if not client.mock_mode and (
        feat_cfg.sharp_threshold == 250.0
        and feat_cfg.max_sharpness_risk == 0.35
        and feat_cfg.high_value_threshold == 1_000_000.0
    ):
        print(
            "WARNING: MOCK_PATRAM=0 (REAL mode) is active while selective.* thresholds in config.yaml "
            "still match their MOCK-calibrated defaults. Recalibrate selective.* on real images."
        )

    rule_engine = RuleEngine(
        arithmetic_tolerance=cfg["verification"]["arithmetic_tolerance"],
        tax_rate_tolerance=cfg["verification"]["tax_rate_tolerance"],
    )
    constraint_graph = ConstraintGraph(tolerance=cfg["verification"]["arithmetic_tolerance"])
    crops_dir = Path(cfg["outputs"]["dir"]) / "crops"

    # 1. Calibrate thresholds strictly on the CALIBRATION split (page-level bootstrap CI upper bound)
    cal_records = [r for r in records if r["split"] == "calibration"]
    cal_pages: list[list[tuple[float, bool, bool]]] = []
    for r in cal_records:
        res = run_single_document(
            r, client, "B3", rule_engine, constraint_graph, CalibrationConfig(), crops_dir, feat_cfg=feat_cfg
        )
        gt = r["ground_truth"]
        page_samples = [
            (f.risk_score, f.checks.all_passed, _values_equal(f.verified_value, gt.get(f.field)))
            for f in res.fields
            if f.field in EVALUATED_FIELDS
        ]
        cal_pages.append(page_samples)

    cal_cfg, rc_curve, cal_block = calibrate_thresholds(
        cal_pages,
        target_accepted_acc=cfg["calibration"]["target_accepted_accuracy"],
        target_ser=cfg["calibration"]["target_silent_error_rate"],
        n_bootstrap=cfg["calibration"]["bootstrap_resamples"],
        seed=cfg["seed"],
    )

    # 2. Evaluate B0-B4 on HELD-OUT TEST split (unseen templates)
    test_records = [r for r in records if r["split"] == "held_out_test"]
    modes: list[AblationMode] = ["B0", "B1", "B2", "B3", "B4"]
    ablations: list[dict[str, Any]] = []
    b4_results = []

    for mode in modes:
        mode_results = [
            run_single_document(r, client, mode, rule_engine, constraint_graph, cal_cfg, crops_dir, feat_cfg=feat_cfg)
            for r in test_records
        ]
        metrics = compute_suite_metrics(
            mode_results,
            manifests_by_id,
            n_bootstrap=cfg["calibration"]["bootstrap_resamples"],
            seed=cfg["seed"],
        )
        metrics["mode"] = mode
        metrics["is_mock"] = client.mock_mode
        ablations.append(metrics)
        if mode == "B4":
            b4_results = mode_results

    # Write outputs
    out_dir = Path(cfg["outputs"]["dir"])
    out_dir.mkdir(parents=True, exist_ok=True)

    summary = {
        "dataset": cfg["dataset"]["name"],
        "total_pages": manifest["total_pages"],
        "calibration_pages": len(cal_records),
        "held_out_test_pages": len(test_records),
        "is_mock": client.mock_mode,
        "calibration": cal_block,
        "calibrated_thresholds": {
            "accept_max_risk": cal_cfg.accept_max_risk,
            "abstain_min_risk": cal_cfg.abstain_min_risk,
        },
        "ablations": ablations,
        "risk_coverage_curve": rc_curve,
    }
    Path(cfg["outputs"]["eval_summary"]).write_text(json.dumps(summary, indent=2), encoding="utf-8")

    with Path(cfg["outputs"]["risk_coverage_csv"]).open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "threshold",
                "coverage",
                "accepted_accuracy",
                "silent_error_rate",
                "ser_ci_low",
                "ser_ci_high",
                "ci_method",
            ],
        )
        writer.writeheader()
        writer.writerows(rc_curve)

    ab_fields = [
        "mode",
        "documents",
        "total_fields",
        "silent_error_rate_pct",
        "silent_error_rate_ci95",
        "coverage_pct",
        "coverage_ci95",
        "accepted_field_accuracy_pct",
        "error_detection_recall_pct",
        "false_correction_rate_pct",
        "avg_patram_calls_per_doc",
        "avg_latency_ms",
        "is_mock",
    ]
    with Path(cfg["outputs"]["ablations_csv"]).open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=ab_fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(ablations)

    _write_failure_cases(b4_results, manifests_by_id, Path(cfg["outputs"]["failure_cases_md"]))
    _generate_charts(ablations, rc_curve, Path(cfg["outputs"]["charts_dir"]))
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
