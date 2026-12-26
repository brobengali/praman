# Pramaan — Self-Verifying Document Intelligence Engine

> **Every extracted value must earn its trust.**

Pramaan detects silent extraction errors in Document AI outputs without knowing the ground truth beforehand. It combines a **NetworkX Document Constraint Graph**, **Counterfactual Visual Verification** (cropped, CLAHE contrast-enhanced, and 2× upscaled regions), **Adaptive Targeted Re-extraction**, and **Calibrated Selective Prediction** (`ACCEPT` / `RETRY` / `ABSTAIN`).

## Quick Start

### 1. Backend (FastAPI + Pramaan Engine)
```powershell
python -m uvicorn backend.app:app --reload --port 8000
```

To point Pramaan at a live **Patram 1.5** OpenAI-compatible vLLM/TGI endpoint:
```powershell
$env:PATRAM_BASE_URL="https://your-gpu-endpoint/v1"
$env:PATRAM_MODEL="patram-1.5"
```

### 2. Frontend (Next.js Forensic Inspector & Benchmark Dashboard)
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000`.

### 3. Tests
```powershell
python -m pytest backend/tests/test_pramaan.py -v
```
