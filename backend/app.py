from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

_HERE = Path(__file__).resolve().parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

from pramaan.benchmark_gen import generate_pramaan_bench, render_document_image
from pramaan.evaluator import run_full_benchmark_suite
from pramaan.patram_adapter import BenchmarkPatramAdapter, PatramVLMClient
from pramaan.pipeline import PipelineMode, run_verification_pipeline
from pramaan.selective_predictor import RiskThresholds
from pramaan.visual_verifier import generate_counterfactual_crops

BASE_DIR = _HERE.parent
IS_VERCEL = bool(os.getenv("VERCEL"))
DATA_DIR = Path("/tmp/pramaan_bench") if IS_VERCEL else (BASE_DIR / "data" / "pramaan_bench")
MANIFEST_PATH = DATA_DIR / "manifests.json"
BENCHMARK_CACHE_PATH = DATA_DIR / "benchmark_results.json"

app = FastAPI(
    title="Pramaan — Self-Verifying Document Intelligence Engine",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _ensure_dataset() -> list[dict[str, Any]]:
    if not MANIFEST_PATH.exists():
        count = 30 if IS_VERCEL else 90
        return generate_pramaan_bench(DATA_DIR, total_docs=count, seed=42)
    return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))


def _current_execution_mode() -> str:
    return "live" if PatramVLMClient().is_configured else "synthetic"


@app.get("/static/docs/{doc_id}.png")
def serve_doc_image(doc_id: str) -> FileResponse:
    manifests = _ensure_dataset()
    img_path = DATA_DIR / "docs" / f"{doc_id}.png"
    if not img_path.exists():
        manifest = next((m for m in manifests if m["doc_id"] == doc_id), None)
        if manifest is None:
            raise HTTPException(status_code=404, detail=f"Document '{doc_id}' not found")
        render_document_image(manifest, img_path, template_variant=manifest.get("template_variant", 0))
    return FileResponse(img_path, media_type="image/png", headers={"Cache-Control": "public, max-age=3600"})


@app.get("/static/crops/{doc_id}/{filename}")
def serve_crop_image(doc_id: str, filename: str) -> FileResponse:
    manifests = _ensure_dataset()
    crop_path = DATA_DIR / "crops" / doc_id / filename
    if not crop_path.exists():
        manifest = next((m for m in manifests if m["doc_id"] == doc_id), None)
        if manifest is None:
            raise HTTPException(status_code=404, detail=f"Document '{doc_id}' not found")
        doc_img = DATA_DIR / "docs" / f"{doc_id}.png"
        if not doc_img.exists():
            render_document_image(manifest, doc_img, template_variant=manifest.get("template_variant", 0))
        # Determine field prefix from filename: <field>_(cropped|contrast|upscaled2x).png
        stem = Path(filename).stem
        field_prefix = stem
        for suffix in ("_cropped", "_contrast", "_upscaled2x"):
            if stem.endswith(suffix):
                field_prefix = stem[: -len(suffix)]
                break
        bboxes = manifest.get("field_bboxes", {})
        bbox_list = bboxes.get(field_prefix) or bboxes.get("invoice_total") or [400, 650, 620, 740]
        bbox = tuple(int(x) for x in bbox_list[:4])
        generate_counterfactual_crops(
            image_path=doc_img,
            bbox=(bbox[0], bbox[1], bbox[2], bbox[3]),
            out_dir=DATA_DIR / "crops" / doc_id,
            prefix=field_prefix,
        )
    if not crop_path.exists():
        raise HTTPException(status_code=404, detail=f"Crop '{filename}' not found")
    return FileResponse(crop_path, media_type="image/png", headers={"Cache-Control": "public, max-age=3600"})


# Ensure static directories exist before mounting fallback static handler
(DATA_DIR / "docs").mkdir(parents=True, exist_ok=True)
(DATA_DIR / "crops").mkdir(parents=True, exist_ok=True)
app.mount("/static", StaticFiles(directory=str(DATA_DIR)), name="static")


class VerifyRequest(BaseModel):
    mode: PipelineMode = "B4"
    accept_max_risk: float = 0.25
    abstain_min_risk: float = 0.60


@app.get("/api/health")
def health() -> dict[str, Any]:
    patram = PatramVLMClient()
    return {
        "status": "ok",
        "patram_remote_configured": patram.is_configured,
        "execution_mode": _current_execution_mode(),
        "dataset_ready": MANIFEST_PATH.exists(),
    }


@app.get("/api/documents")
def list_documents(split: str | None = None, limit: int = 100) -> dict[str, Any]:
    manifests = _ensure_dataset()
    split_counts = {
        "all": len(manifests),
        "development": sum(1 for m in manifests if m.get("split") == "development"),
        "calibration": sum(1 for m in manifests if m.get("split") == "calibration"),
        "hidden_test": sum(1 for m in manifests if m.get("split") == "hidden_test"),
    }
    items = []
    for m in manifests:
        if split and m["split"] != split:
            continue
        items.append(
            {
                "doc_id": m["doc_id"],
                "doc_type": m["doc_type"],
                "split": m["split"],
                "corruption": m["corruption"],
                "corrupted_field": m["corrupted_field"],
                "is_source_error": m["is_source_error"],
                "vendor_name": m["ground_truth"]["vendor_name"],
                "total": m["ground_truth"]["total"],
                "image_url": f"/static/docs/{m['doc_id']}.png",
            }
        )
        if len(items) >= limit:
            break
    return {
        "count": len(items),
        "total_documents": len(manifests),
        "split_counts": split_counts,
        "execution_mode": _current_execution_mode(),
        "documents": items,
    }


@app.post("/api/documents/{doc_id}/verify")
def verify_document(doc_id: str, req: VerifyRequest | None = None) -> dict[str, Any]:
    manifests = _ensure_dataset()
    manifest = next((m for m in manifests if m["doc_id"] == doc_id), None)
    if manifest is None:
        raise HTTPException(status_code=404, detail=f"Document '{doc_id}' not found")

    body = req or VerifyRequest()
    img_path = DATA_DIR / "docs" / f"{doc_id}.png"
    if not img_path.exists():
        render_document_image(manifest, img_path, template_variant=manifest.get("template_variant", 0))
    adapter = BenchmarkPatramAdapter(manifest)
    thresholds = RiskThresholds(
        accept_max_risk=body.accept_max_risk,
        abstain_min_risk=body.abstain_min_risk,
    )
    result = run_verification_pipeline(
        doc_id=doc_id,
        image_path=img_path,
        client=adapter,
        mode=body.mode,
        crops_dir=DATA_DIR / "crops",
        thresholds=thresholds,
        execution_mode="synthetic",
    )
    return result.model_dump()


@app.get("/api/benchmark")
def get_benchmark(split: str | None = Query(default=None), refresh: bool = False) -> dict[str, Any]:
    manifests = _ensure_dataset()
    if BENCHMARK_CACHE_PATH.exists() and not refresh and split is None:
        return json.loads(BENCHMARK_CACHE_PATH.read_text(encoding="utf-8"))

    results = run_full_benchmark_suite(manifests, DATA_DIR, split=split)
    if split is None:
        BENCHMARK_CACHE_PATH.write_text(json.dumps(results, indent=2), encoding="utf-8")
    return results
