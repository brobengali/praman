# Pramaan — Selective and Evidence-Grounded Verification for Document VLMs

**Track 3 — Zero Silent Errors | BharatGen Patram Innovision Hackathon**

> **Every extracted value must earn its trust.**

Pramaan detects silent extraction errors in Document Vision-Language Model (VLM) outputs **without knowing the ground truth beforehand**. It wraps `bharatgenai/Patram1.5-7B` with a deterministic hard-rule engine, a NetworkX constraint graph, calibrated selective prediction (`ACCEPT` / `REVIEW` / `ABSTAIN`), and a single targeted region re-read for suspicious fields.

---

## Architecture

```text
Document Image ─▶ PatramClient (B0/B1) ─▶ RuleEngine + ConstraintGraph
                                                 │
        ┌─────────────────────────┬──────────────┴──────────────────┐
        ▼ (passes rules & low risk) ▼ (suspicious / low conf)       ▼ (occluded / missing)
      ACCEPT                 TargetedRetry (1x crop)              ABSTAIN
                                  │
                    ┌─────────────┴─────────────┐
                    ▼ (resolves & passes rules) ▼ (confirms printed discrepancy)
                CORRECTED (ACCEPT)       SOURCE_DISCREPANCY (REVIEW)
```

---

## Reproducibility Commands

### 1. Environment Setup
```powershell
python -m pip install -r requirements.txt
```

Optional environment variables (for real GPU inference with `bharatgenai/Patram1.5-7B`):
- `HF_TOKEN`: Hugging Face access token
- `PATRAM_MODEL_ID`: defaults to `bharatgenai/Patram1.5-7B`
- `DEVICE`: `auto` | `cuda` | `cpu`
- `CACHE_DIR`: defaults to `outputs/cache`
- `MOCK_PATRAM`: set `1` for deterministic cached mock evaluation when no GPU is attached (default in `config.yaml`)

### 2. Run Unit Tests
```powershell
$env:PYTHONPATH="src"
python -m pytest tests/test_track3.py -v
```

### 3. Run Full Track 3 Evaluation (`Pramaan-Stress`, 150 pages)
```powershell
$env:PYTHONPATH="src"
python -m pramaan.eval.run_eval --config config.yaml
```

This generates:
- `data/pramaan_stress/manifest.json` & 150 rendered PNGs (`development`: 60, `calibration`: 38, `held_out_test`: 52 with unseen template `T2`)
- `outputs/eval_summary.json`
- `outputs/ablations.csv`
- `outputs/risk_coverage.csv`
- `outputs/failure_cases.md`
- `outputs/charts/silent_error_rate.png` & `outputs/charts/risk_coverage_curve.png`
- `outputs/raw_patram_calls.jsonl` (every prompt & raw output, cached by image + prompt + model + quantization hash)

---

## Measured Held-Out Test Results (`is_mock: true`)

Evaluated on **52 unseen-template pages** (`312` fields) from `Pramaan-Stress` (`outputs/eval_summary.json`):

| Mode | Description | Silent Error Rate (↓) | 95% Bootstrap CI | Coverage (↑) | Accepted Acc. | Error Recall | False Corr. | Calls/Doc |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **B0** | Vanilla Patram | `11.22%` | `[8.97, 13.14]` | `100.0%` | `88.78%` | `0.0%` | `0.0%` | `1.00` |
| **B1** | Improved Prompt | `5.77%` | `[3.85, 8.01]` | `100.0%` | `94.23%` | `0.0%` | `0.0%` | `1.00` |
| **B2** | Hard Rules Only | `2.13%` | `[0.69, 3.87]` | `90.38%` | `97.87%` | `66.67%` | `0.0%` | `1.00` |
| **B3** | Hard Rules + Selective Decision | `2.13%` | `[0.69, 3.87]` | `90.38%` | `97.87%` | `66.67%` | `0.0%` | `1.00` |
| **B4** | **B3 + Targeted Retry (1×)** | **`2.11%`** | **`[0.69, 3.85]`** | **`91.35%`** | **`97.89%`** | `66.67%` | `0.0%` | `1.58` |

> **Honest Disclosure:** Because no local CUDA GPU or `HF_TOKEN` was available in this environment, all measured results above were produced with `MOCK_PATRAM=true` (`is_mock: true`) using deterministic cached fixtures. Public benchmark evaluation (DocVQA/FUNSD/SROIE) was not run in this environment due to offline sandbox network restrictions and is documented as a limitation in [REPORT.md](file:///c:/Users/rahul/OneDrive/Desktop/praman/REPORT.md).
