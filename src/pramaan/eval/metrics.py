from __future__ import annotations

from typing import Any
import numpy as np
from scipy.stats import beta as beta_dist

from pramaan.extraction.schema import (
    DocumentVerificationResult,
    FieldStatus,
    SelectiveDecisionLabel,
)

EVALUATED_FIELDS = ("gstin", "issue_date", "subtotal", "tax_amount", "discount", "total")


def clopper_pearson_upper(k: int, n: int, alpha: float = 0.05) -> float:
    """One-sided Clopper-Pearson upper bound for k successes in n trials."""
    if n <= 0:
        return 0.0
    if k >= n:
        return 1.0
    return float(beta_dist.ppf(1.0 - alpha, k + 1, n - k))


def clopper_pearson_ci(k: int, n: int, alpha: float = 0.05) -> list[float]:
    """Two-sided exact Clopper-Pearson binomial confidence interval [low, high]."""
    if n <= 0:
        return [0.0, 0.0]
    low = 0.0 if k <= 0 else float(beta_dist.ppf(alpha / 2.0, k, n - k + 1))
    high = 1.0 if k >= n else float(beta_dist.ppf(1.0 - alpha / 2.0, k + 1, n - k))
    return [low, high]


def _values_equal(pred: Any, gt: Any) -> bool:
    if pred is None or gt is None:
        return False
    if isinstance(gt, (int, float)) or isinstance(pred, (int, float)):
        try:
            return abs(float(pred) - float(gt)) <= 1.0
        except (TypeError, ValueError):
            return False
    return str(pred).strip().upper() == str(gt).strip().upper()


def compute_suite_metrics(
    results: list[DocumentVerificationResult],
    manifests_by_id: dict[str, dict[str, Any]],
    n_bootstrap: int = 1000,
    seed: int = 42,
) -> dict[str, Any]:
    total_fields = 0
    accepted_fields = 0
    incorrect_accepted = 0
    all_incorrect_initial = 0
    flagged_incorrect = 0
    corrected_fields = 0
    false_corrections = 0
    total_calls = 0
    total_latency = 0.0
    doc_all_correct = 0
    doc_accepted = 0
    retries_triggered = 0
    retries_resolved = 0
    retry_calls_total = 0

    page_stats: list[dict[str, float]] = []

    correction_counts_by_source: dict[str, int] = {
        "targeted_retry": 0,
        "hard_rule_correction": 0,
        "source_inconsistency_handling": 0,
        "other": 0,
    }
    source_inconsistency_silently_corrected = 0

    for res in results:
        rec = manifests_by_id[res.doc_id]
        gt = rec["ground_truth"]
        total_calls += res.patram_calls
        total_latency += res.latency_ms
        for ev in res.retry_events:
            if ev.retry_triggered:
                retries_triggered += 1
                retry_calls_total += ev.retry_calls
                if ev.retry_resolved:
                    retries_resolved += 1
        for ce in res.correction_events:
            src = ce.correction_source
            correction_counts_by_source[src] = correction_counts_by_source.get(src, 0) + 1
            if rec.get("label_type") == "source_inconsistency":
                source_inconsistency_silently_corrected += 1

        p_total = 0
        p_acc = 0
        p_inc_acc = 0
        p_correct = 0

        for f in res.fields:
            if f.field not in EVALUATED_FIELDS:
                continue
            gt_val = gt.get(f.field)
            total_fields += 1
            p_total += 1

            init_ok = _values_equal(f.initial_value, gt_val)
            final_ok = _values_equal(f.verified_value, gt_val)
            if final_ok:
                p_correct += 1

            if not init_ok:
                all_incorrect_initial += 1
                if final_ok or f.decision in (SelectiveDecisionLabel.REVIEW, SelectiveDecisionLabel.ABSTAIN):
                    flagged_incorrect += 1

            if f.status == FieldStatus.CORRECTED:
                corrected_fields += 1
                if init_ok and not final_ok:
                    false_corrections += 1

            if f.decision == SelectiveDecisionLabel.ACCEPT:
                accepted_fields += 1
                p_acc += 1
                if not final_ok:
                    incorrect_accepted += 1
                    p_inc_acc += 1

        if p_correct == p_total:
            doc_all_correct += 1
        if res.document_decision == SelectiveDecisionLabel.ACCEPT:
            doc_accepted += 1

        page_stats.append(
            {
                "total": float(p_total),
                "accepted": float(p_acc),
                "inc_accepted": float(p_inc_acc),
                "correct": float(p_correct),
            }
        )

    ser = (incorrect_accepted / accepted_fields * 100.0) if accepted_fields else 0.0
    coverage = (accepted_fields / total_fields * 100.0) if total_fields else 0.0
    acc_acc = ((accepted_fields - incorrect_accepted) / accepted_fields * 100.0) if accepted_fields else 100.0
    recall = (flagged_incorrect / all_incorrect_initial * 100.0) if all_incorrect_initial else 100.0
    false_corr_rate = (false_corrections / corrected_fields * 100.0) if corrected_fields else 0.0

    # Page-level bootstrap 95% confidence intervals
    rng = np.random.default_rng(seed)
    n_pages = len(page_stats)
    ser_boot = []
    cov_boot = []
    if n_pages > 0:
        for _ in range(n_bootstrap):
            idxs = rng.integers(0, n_pages, size=n_pages)
            b_tot = sum(page_stats[i]["total"] for i in idxs)
            b_acc = sum(page_stats[i]["accepted"] for i in idxs)
            b_inc = sum(page_stats[i]["inc_accepted"] for i in idxs)
            ser_boot.append((b_inc / b_acc * 100.0) if b_acc > 0 else 0.0)
            cov_boot.append((b_acc / b_tot * 100.0) if b_tot > 0 else 0.0)

    if incorrect_accepted < 10:
        cp_ser = clopper_pearson_ci(incorrect_accepted, accepted_fields)
        ser_ci = [round(cp_ser[0] * 100.0, 2), round(cp_ser[1] * 100.0, 2)]
        ser_ci_method = "clopper_pearson"
    else:
        ser_ci = [round(float(np.percentile(ser_boot, 2.5)), 2), round(float(np.percentile(ser_boot, 97.5)), 2)] if ser_boot else [0.0, 0.0]
        ser_ci_method = "bootstrap"

    cov_ci = [round(float(np.percentile(cov_boot, 2.5)), 2), round(float(np.percentile(cov_boot, 97.5)), 2)] if cov_boot else [0.0, 0.0]

    cp_rec = clopper_pearson_ci(flagged_incorrect, all_incorrect_initial)
    recall_ci = [round(cp_rec[0] * 100.0, 2), round(cp_rec[1] * 100.0, 2)]
    recall_ci_method = "clopper_pearson" if flagged_incorrect < 10 or (all_incorrect_initial - flagged_incorrect) < 10 else "clopper_pearson"

    cp_fc = clopper_pearson_ci(false_corrections, corrected_fields)
    fc_ci = [round(cp_fc[0] * 100.0, 2), round(cp_fc[1] * 100.0, 2)]
    fc_ci_method = "clopper_pearson"

    return {
        "documents": len(results),
        "total_fields": total_fields,
        "silent_error_counts": f"{incorrect_accepted}/{accepted_fields}",
        "silent_error_rate_pct": round(ser, 2),
        "silent_error_rate_ci95": ser_ci,
        "silent_error_rate_ci_method": ser_ci_method,
        "coverage_pct": round(coverage, 2),
        "coverage_ci95": cov_ci,
        "coverage_ci_method": "bootstrap",
        "accepted_field_accuracy_pct": round(acc_acc, 2),
        "error_detection_recall_pct": round(recall, 2),
        "error_detection_recall_ci95": recall_ci,
        "error_detection_recall_ci_method": recall_ci_method,
        "false_correction_rate_pct": round(false_corr_rate, 2),
        "false_correction_rate_ci95": fc_ci,
        "false_correction_rate_ci_method": fc_ci_method,
        "avg_patram_calls_per_doc": round(total_calls / len(results), 2) if results else 0.0,
        "avg_latency_ms": round(total_latency / len(results), 2) if results else 0.0,
        "doc_exact_match_pct": round(doc_all_correct / len(results) * 100.0, 2) if results else 0.0,
        "doc_accept_rate_pct": round(doc_accepted / len(results) * 100.0, 2) if results else 0.0,
        "retry_trigger_rate_pct": round(retries_triggered / total_fields * 100.0, 2) if total_fields else 0.0,
        "retry_resolution_rate_pct": round(retries_resolved / retries_triggered * 100.0, 2) if retries_triggered else 0.0,
        "retry_calls_total": retry_calls_total,
        "corrected_fields_count": corrected_fields,
        "correction_counts_by_source": correction_counts_by_source,
        "source_inconsistency_silently_corrected": source_inconsistency_silently_corrected,
    }
