# Pramaan — 3-Minute Demo Script (`VIDEO_SCRIPT.md`)

**Total Runtime:** 3:00 (180 seconds)  
**Track:** Track 3 — Zero Silent Errors

---

### 0:00 – 0:20 | The Convincing Wrong Extraction
- **On-Screen Text (0:00–0:15):** *"Results shown are from a deterministic mock Patram client. Real inference was not available in this environment."*
- **Visual:** Show `INV-2026-0000` (`data/pramaan_stress/images/INV-2026-0000.png`) side-by-side with `B0` Vanilla Patram JSON output.
- **Narration:** "Document AI models routinely output 100% valid JSON that is silently wrong. Here, an invoice has Quantity 12, Unit Price ₹1,000, Subtotal ₹12,000, and 18% GST ₹2,160. The printed total is ₹14,160—but vanilla extraction reads ₹1,41,600. Every required field exists, so a standard pipeline accepts it."

### 0:20 – 0:45 | Consequences of Silent Errors
- **Visual:** Highlight `B0` metrics in `outputs/eval_summary.json` (`SER = 11.22%`, `Accepted Accuracy = 88.78%`).
- **Narration:** "In production finance, a 10× silent error means overpaying a vendor by ₹1.27 lakh or failing an audit. On our held-out Pramaan-Stress benchmark, vanilla extraction exhibits an 11.22% Silent Error Rate—meaning more than 1 in 9 accepted fields is wrong."

### 0:45 – 1:30 | How Pramaan Detects and Corrects
- **Visual:** Run `B4` on `INV-2026-0000` and show the Evidence JSON (`status: CORRECTED`, `decision: ACCEPT`, `checks.arithmetic: true`, `retry_count: 1`, `evidence.bbox`). Also show a `source_inconsistency` case (`PO-2026-0101`, `status: SOURCE_DISCREPANCY`, `decision: REVIEW`).
- **Narration:** "Pramaan checks deterministic hard rules—Indian comma parsing, line-item and total arithmetic, GSTIN mod-36 checksums, and date ordering—and builds a NetworkX constraint graph. It pinpoints `total` as the suspect field, crops that region, and runs one targeted re-read. For `INV-2026-0000`, it recovers ₹14,160 and marks it `CORRECTED`. When the paper itself has wrong math (`PO-2026-0101`), Pramaan preserves the printed value and flags `SOURCE_DISCREPANCY` for human review."

### 1:30 – 2:00 | Unreadable Document Triggers Abstention
- **Visual:** Show `PO-2026-0099` (`stamp_occlusion`) and its entry in `outputs/failure_cases.md` (`decision: ABSTAIN`, `status: ABSTAINED`, `risk: 0.95`).
- **Narration:** "When a red PAID stamp occludes the total on `PO-2026-0099`, targeted re-reading still cannot verify the digits. Pramaan refuses to guess—it assigns risk 0.95 and outputs `ABSTAIN`, routing only genuinely unreadable fields to a human."

### 2:00 – 2:35 | Benchmark Comparison (`B0–B4`)
- **Visual:** Display `outputs/charts/silent_error_rate.png` and `outputs/charts/risk_coverage_curve.png` alongside `outputs/ablations.csv`.
- **Narration:** "On 52 unseen-template held-out pages in Pramaan-Stress, Pramaan reduces Silent Error Rate from 11.22% (`B0`) down to 2.11% (`B4`) with 91.35% automatic coverage, 97.89% accepted-field accuracy, and 0.0% false corrections—at just 1.58 model calls per document."

### 2:35 – 3:00 | Reproducibility, Limitations, and Impact
- **Visual:** Show `python -m pytest` and `python -m pramaan.eval.run_eval --config config.yaml` terminal output.
- **Narration:** "Everything is reproducible in two commands, with full JSONL call caching and page-level bootstrap confidence intervals. We transparently note that local evaluation ran in deterministic mock mode (`is_mock: true`) without a GPU, and real `bharatgenai/Patram1.5-7B` inference is ready via `PATRAM_VLLM_URL` or `HF_TOKEN`. Every extracted value must earn its trust."
