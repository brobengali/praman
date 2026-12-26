# Pramaan — Self-Verifying Document Intelligence

> **Every extracted value must earn its trust.**

Pramaan is an AI verification system for invoices, purchase orders, and financial documents. It catches silent AI reading mistakes **without knowing the correct answer beforehand**.

---

## Why This Exists (The Problem)

When an AI reads a scanned invoice and outputs structured data (JSON), everything can look "technically valid" on the surface—every field is filled in, the format is right—yet a number is completely wrong.

Consider a real-world example (`INV-2026-0042` included in this project):

| Field | Printed on Paper | What Vanilla AI Read |
| --- | --- | --- |
| Quantity | `12` | `12` |
| Unit Price | `₹1,000` | `₹1,000` |
| Subtotal | `₹12,000` | `₹12,000` |
| GST (18%) | `₹2,160` | `₹2,160` |
| **Total** | **`₹14,160`** | **`₹1,41,600`** *(10× too high!)* |

A normal pipeline sees valid JSON and blindly accepts `₹1,41,600`. If that goes straight into an accounting system, someone overpays by ₹1,27,440.

**Pramaan solves this.** It automatically notices that the numbers don't add up, pinpoints *which* field is suspicious, zooms in on that exact spot on the page, re-reads it with enhanced contrast, and decides whether to **Accept**, **Fix**, or **Ask a Human**.

---

## How Pramaan Works (In Plain English)

1. **Check the Math (Document Constraint Graph)**  
   Pramaan connects every number on a document with rules (`Quantity × Price = Line Total`, `Subtotal + GST - Discount = Total`). If a rule breaks, it traces which single field is most likely wrong—instead of blaming the whole page.

2. **Take a Closer Look (Counterfactual Visual Verification)**  
   Instead of re-reading the entire page (which wastes compute and often repeats the same mistake), Pramaan crops *only* the suspicious box and creates enhanced versions of it:
   - **Cropped** region
   - **Contrast-enhanced & sharpened** region (to cut through blur or faint ink)
   - **2× zoomed-in** region (for tiny digits)

3. **Distinguish AI Mistakes from Paper Typos**  
   - If the zoomed-in reads agree on `₹14,160` and the math now works → Pramaan marks it **CORRECTED** and accepts it.
   - If the zoomed-in reads confirm `₹1,41,600` is actually printed on the paper → Pramaan preserves what's printed and flags **SOURCE_DISCREPANCY** (the vendor's bill itself has bad math).
   - If a stamp or missing ink hides the number → Pramaan **ABSTAINS** and sends it to a human reviewer.

4. **Risk-Calibrated Decisions**  
   Every field gets a risk score (`0.00` to `1.00`) and an audit trail with exact pixel coordinates (`bbox`), so downstream software knows *why* a value was trusted.

---

## What You Can Do in the App

Once running, the web dashboard has three workspaces:

- **Document Inspector**: Browse 90 synthetic Indian GST invoices and purchase orders (including blurred scans, stamp overlaps, O/0 confusion, and source math errors). Click any field to highlight its box on the document, inspect the zoomed-in counterfactual crops, read the step-by-step audit trace, or view the Evidence JSON.
- **Constraint Graph**: See how the document's numbers connect mathematically, which rule failed, and adjust the **Risk Threshold sliders** live to see how stricter or looser settings change the Accept/Abstain decision.
- **Pramaan-Bench & Ablations**: Run and inspect the benchmark comparing 5 methods (`B0` Vanilla AI through `B4` Full Pramaan) on **Silent Error Rate (SER)**, **Automatic Coverage**, and **Inference Calls per Document**.

---

## How to Run It

### Prerequisites
- **Python 3.10+**
- **Node.js 18+**

### 1. Start the Backend (API & Verification Engine)
From the project root (`praman/`):
```powershell
python -m uvicorn backend.app:app --reload --port 8000
```
On first run, this automatically generates the synthetic **Pramaan-Bench** dataset (`90` GST invoices and purchase orders with ground truth and bounding boxes) in `data/pramaan_bench/`.

*(Optional)* To connect a live **Patram 1.5** vision-language model running on a GPU server (vLLM / OpenAI-compatible API), set:
```powershell
$env:PATRAM_BASE_URL="https://your-gpu-endpoint/v1"
$env:PATRAM_MODEL="patram-1.5"
```
Without a remote GPU configured, Pramaan uses its built-in reproducible benchmark adapter so you can test the entire verification pipeline and UI locally.

### 2. Start the Frontend (Dashboard)
In a second terminal:
```powershell
cd frontend
npm install
npm run dev
```
Open **http://localhost:3000** in your browser.

### 3. Run Automated Tests
```powershell
python -m pytest backend/tests/test_pramaan.py -v
```

---

## Measured Benchmark Results (90-Document Local Suite)

| Method | Description | Silent Error Rate (↓) | Automatic Coverage (↑) | Field Accuracy | Avg Calls / Doc |
| --- | --- | --- | --- | --- | --- |
| **B0** | Vanilla extraction | `7.26%` | `100.0%` | `92.74%` | `1.00` |
| **B1** | Improved prompting | `2.15%` | `100.0%` | `97.85%` | `1.00` |
| **B2** | Majority voting (3× full page) | `7.26%` | `100.0%` | `92.74%` | `3.00` |
| **B3** | Constraint graph only | `0.00%` | `64.97%` | `92.74%` | `1.00` |
| **B4** | **Full Pramaan (Graph + Counterfactuals)** | **`0.00%`** | **`77.66%`** | **`96.26%`** | `3.87` |

---

## Project Structure

```text
praman/
├── backend/
│   ├── app.py                     # FastAPI server & endpoints
│   ├── pramaan/
│   │   ├── benchmark_gen.py       # Synthetic invoice/PO & corruption generator
│   │   ├── constraint_graph.py    # NetworkX math & fault localization
│   │   ├── evaluator.py           # B0–B4 evaluation & risk-coverage curves
│   │   ├── indian_numbers.py      # ₹ / lakh-crore parser & formatter
│   │   ├── patram_adapter.py      # Patram 1.5 VLM client & benchmark adapter
│   │   ├── pipeline.py            # Main verification orchestrator
│   │   ├── schemas.py             # Pydantic data models
│   │   ├── selective_predictor.py # Risk scoring & Accept/Retry/Abstain logic
│   │   └── visual_verifier.py     # OpenCV counterfactual crops & agreement
│   └── tests/test_pramaan.py      # Automated unit tests
└── frontend/
    ├── app/page.tsx               # 3-pane forensic workspace
    └── components/                # DocumentCanvas, ConstraintGraphView, BenchmarkView
```
