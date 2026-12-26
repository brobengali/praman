# Pramaan: Selective and Evidence-Grounded Verification for Document Vision-Language Models

**Track 3 — Zero Silent Errors | BharatGen Patram Innovision Hackathon**

## 1. Problem Statement
Document Vision-Language Models (VLMs) such as `bharatgenai/Patram1.5-7B` can emit syntactically valid JSON that passes schema validation while containing high-impact silent numerical errors (e.g., reading `₹14,160` as `₹1,41,600` due to a missing decimal or Indian comma misread). Conventional pipelines that blindly accept schema-valid JSON propagate silent errors into downstream accounting and ERP systems.

We ask: **Can we detect and mitigate when a Document VLM is wrong without knowing the ground truth beforehand, while preserving high automatic coverage?**

## 2. System Design
Pramaan wraps Patram 1.5 with four deterministic and selective layers:
1. **PatramClient (`src/pramaan/inference/patram_client.py`)**: Supports `bharatgenai/Patram1.5-7B` via Transformers (BF16/4-bit) or vLLM, plus a deterministic cached mock mode (`MOCK_PATRAM=1`). Every call is content-hash cached (`image_hash + prompt_hash + model + quantization`) and logged to `outputs/raw_patram_calls.jsonl`.
2. **Deterministic RuleEngine (`src/pramaan/verification/rules.py`)**: Enforces hard rules: required fields, Indian comma number parsing (`1,41,600` → `141600`), line-item arithmetic (`subtotal = Σ qty × unit_price`), grand total (`total = subtotal + tax - discount`), tax-rate consistency, 15-character GSTIN mod-36 checksum, date ordering (`issue_date <= due_date`), duplicate field conflict detection, missing/abstained detection, and currency/decimal sanity. **Any field failing a hard rule can never be `ACCEPT`.**
3. **ConstraintGraph (`src/pramaan/verification/constraints.py`)**: Models field dependencies as a NetworkX directed graph to localize which specific field is implicated when an equation fails.
4. **SelectiveDecision & TargetedRetry (`src/pramaan/decision/selective.py`, `src/pramaan/retry/targeted.py`)**: Calibrates `accept_max_risk` exclusively on the `calibration` split using the **page-level bootstrap 95% CI upper bound** (`ser_ci_high <= 2.0%`), selecting `accept_max_risk = 0.45` (`0.00%` SER, `ser_ci = [0.00, 0.00]`, `89.47%` coverage). For suspicious/implicated fields, `TargetedRetry` crops the field region and re-reads it **at most once**. If the retry resolves the rule violation, it is marked `CORRECTED` (`ACCEPT`); if the retry confirms the same printed discrepancy, it is flagged `SOURCE_DISCREPANCY` (`REVIEW`) rather than silently altered; if occluded/unreadable, it triggers `ABSTAIN`.

## 3. Pramaan-Stress Benchmark
We generated **150 synthetic Indian GST invoices and purchase orders** (`seed=20261226`, zero real PII) across three stratified splits:
- **Development** (`60` pages, templates `T0/T1`)
- **Calibration** (`38` pages, templates `T0/T1`, used exclusively for threshold calibration)
- **Held-Out Test** (`52` pages, **unseen template `T2`** to prevent template leakage)

Corruptions are balanced across splits: `clean`, `missing_decimal`, `similar_char` (`O/0`, `I/1`), `stamp_occlusion`, `blurry_scan`, and `source_inconsistency` (separately labeled from extraction errors).

## 4. Measured Results (Held-Out Test Split, `is_mock: true`)

> **Mock-Mode Disclosure:** All results in this section are from the deterministic mock Patram client (`MOCK_PATRAM=1`). Real inference on `bharatgenai/Patram1.5-7B` was not executed due to unavailable GPU access. Real-inference numbers are expected to differ, particularly for `source_inconsistency` and `similar_char` cases where the risk score separation is expected to degrade. The pipeline, evaluation methodology, and CI-based threshold selection are the deliverables.

From `outputs/eval_summary.json` (`52` pages, `312` fields, Clopper-Pearson exact 95% CIs for low/zero-event counts `k < 5` and 1,000-resample page-level bootstrap CIs otherwise):

| Mode | Method | SER (%) ↓ | 95% CI | Coverage (%) ↑ | Accepted Acc. | Recall | False Corr. | Calls/Doc | Latency (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **B0** | Vanilla Patram | `11.22` | `[8.97, 13.14]` | `100.00` | `88.78%` | `0.00%` | `0.00%` | `1.00` | `4.36` |
| **B1** | Improved Prompt | `5.77` | `[3.85, 8.01]` | `100.00` | `94.23%` | `0.00%` | `0.00%` | `1.00` | `3.42` |
| **B2** | Hard Rules Only | `2.13` | `[0.78, 4.57]` *(CP)* | `90.38` | `97.87%` | `66.67%` | `0.00%` | `1.00` | `4.80` |
| **B3** | Hard Rules + Selective | **`0.00`** | `[0.00, 1.33]` *(CP)* | `88.46` | **`100.00%`** | **`100.00%`** | `0.00%` | `1.00` | `170.09` |
| **B4** | B3 + Targeted Retry | **`0.00`** | `[0.00, 1.31]` *(CP)* | **`89.42`** | **`100.00%`** | **`100.00%`** | `0.00%` | `1.58` | `184.59` |

**Key Findings:**
- **CI-Constrained Selective Calibration (`B2` vs `B3`)**: Requiring `ser_ci_high <= 2.0%` on the `calibration` split rejected `t = 0.50` (`ser_ci_high = 2.46%`) and selected `t = 0.45`. On `held_out_test`, `B3` reduces Silent Error Rate from **`2.13%` (`B2`) → `0.00%`** and increases Error Detection Recall from **`66.67%` → `100.00%`** for a `1.92%` coverage trade-off (`90.38%` → `88.46%`).
- **Targeted Retry (`B4`)**: Triggered on `9.62%` of fields (`30` calls across `52` docs, `1.58` calls/doc) with a `10.00%` resolution rate (`3/30` corrections, all from `targeted_retry`; `0` from `source_inconsistency_handling`), recovering coverage to **`89.42%`** and lifting document exact-match from **`65.38%` → `71.15%`** while keeping `SER = 0.00%`.
- **Mock-Constant Guard**: All `selective.sharpness_risk.*` and `selective.plausibility_risk.*` constants live in `config.yaml`, and `run_eval.py` warns if `MOCK_PATRAM=0` is run with mock-calibrated defaults.

## 5. Failure Analysis & Limitations
From `outputs/failure_cases.md`, we observed two concrete limitations:
1. **Tolerance-masked tax errors (`INV-2026-0106`, `INV-2026-0118`)**: A `blurry_scan` `+360.0` error on `tax_amount` fell inside `tax_rate_tolerance = 1.5%`, so `tax_rate` passed while `total` failed; `ConstraintGraph` blamed `total` instead of `tax_amount`, leaving the `tax_amount` error undetected (`66.67%` recall). Tightening `tax_rate_tolerance` or retrying all arithmetic neighbors resolves this.
2. **Small Correction Sample Size**: False correction rate is measured on only 3 corrections; the Clopper-Pearson 95% upper bound of 70.76% means this benchmark does not yet bound false corrections below a practically useful level. A larger correction sample is needed.
3. **Mock & Public Benchmark Scope**: Results reported here use `MOCK_PATRAM=true` (`is_mock: true`) because no CUDA GPU or `HF_TOKEN` was present in the local environment. Public benchmarks (DocVQA/FUNSD/SROIE) were not executed due to offline sandbox network restrictions.
