from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

from fastapi import Cookie, FastAPI, File, Header, HTTPException, Query, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

_HERE = Path(__file__).resolve().parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

from pramaan.benchmark_gen import generate_pramaan_bench, render_document_image
from pramaan.evaluator import run_full_benchmark_suite
from pramaan.patram_adapter import BYOEExtractionAdapter, BenchmarkPatramAdapter, PatramVLMClient
from pramaan.pipeline import PipelineMode, run_verification_pipeline
from pramaan.selective_predictor import RiskThresholds
from pramaan.uploads import (
    MAX_UPLOAD_BYTES,
    RETENTION_SECONDS,
    UploadValidationError,
    delete_upload,
    load_authorized_upload,
    process_and_store_upload,
)
from pramaan.visual_verifier import generate_counterfactual_crops

BASE_DIR = _HERE.parent
IS_VERCEL = bool(os.getenv("VERCEL"))
DATA_DIR = Path("/tmp/pramaan_bench") if IS_VERCEL else (BASE_DIR / "data" / "pramaan_bench")
UPLOAD_DIR = Path("/tmp/pramaan_uploads") if IS_VERCEL else (BASE_DIR / "data" / "pramaan_uploads")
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
        bbox_list = bboxes.get(field_prefix)
        if not bbox_list:
            raise HTTPException(
                status_code=404,
                detail=f"Bounding box for field '{field_prefix}' is not available on '{doc_id}'.",
            )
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
        "execution_mode": "synthetic",
        "max_upload_mb": 4.5 if IS_VERCEL else 10.0,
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
        "execution_mode": "synthetic",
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


class UploadVerifyRequest(BaseModel):
    mode: PipelineMode = "B4"
    accept_max_risk: float = 0.25
    abstain_min_risk: float = 0.60
    extracted_json: dict[str, Any] | None = None
    entry_mode: str | None = None
    delete_after_verify: bool = False


def _resolve_token(
    header_tok: str | None,
    query_tok: str | None,
    cookie_tok: str | None = None,
) -> str | None:
    return header_tok or query_tok or cookie_tok


@app.post("/api/uploads")
async def create_upload(response: Response, file: UploadFile = File(...)) -> dict[str, Any]:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    # Read bounded bytes (+1 to detect > 10 MB without buffering unbounded payloads)
    raw = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds the 10 MB maximum upload size.")
    try:
        rec = process_and_store_upload(raw, file.filename or "document", UPLOAD_DIR)
    except UploadValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    # Store upload token in HttpOnly SameSite=Lax cookie so URLs never expose credentials
    response.set_cookie(
        key="pramaan_upload_token",
        value=rec.access_token,
        httponly=True,
        samesite="lax",
        max_age=RETENTION_SECONDS,
        path="/",
    )

    return {
        "upload_id": rec.upload_id,
        "access_token": rec.access_token,
        "filename": rec.filename,
        "mime_type": rec.mime_type,
        "size_bytes": rec.size_bytes,
        "page_count": rec.page_count,
        "width": rec.width,
        "height": rec.height,
        "expires_in_seconds": RETENTION_SECONDS,
        "preview_url": f"/api/uploads/{rec.upload_id}/page/1",
    }


@app.get("/api/uploads/{upload_id}/page/{page_num}")
def get_upload_page(
    upload_id: str,
    page_num: int,
    token: str | None = Query(default=None),
    x_upload_token: str | None = Header(default=None),
    pramaan_upload_token: str | None = Cookie(default=None),
) -> FileResponse:
    tok = _resolve_token(x_upload_token, token, pramaan_upload_token)
    try:
        _, doc_dir = load_authorized_upload(upload_id, tok, UPLOAD_DIR)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    page_path = doc_dir / f"page_{page_num}.png"
    if not page_path.exists():
        raise HTTPException(status_code=404, detail=f"Page {page_num} not found.")
    return FileResponse(page_path, media_type="image/png", headers={"Cache-Control": "private, no-store"})


@app.post("/api/uploads/{upload_id}/verify")
def verify_upload(
    upload_id: str,
    req: UploadVerifyRequest | None = None,
    token: str | None = Query(default=None),
    x_upload_token: str | None = Header(default=None),
    pramaan_upload_token: str | None = Cookie(default=None),
) -> dict[str, Any]:
    tok = _resolve_token(x_upload_token, token, pramaan_upload_token)
    try:
        meta, doc_dir = load_authorized_upload(upload_id, tok, UPLOAD_DIR)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    body = req or UploadVerifyRequest()
    page_1 = doc_dir / "page_1.png"
    if not page_1.exists():
        raise HTTPException(status_code=404, detail="Uploaded document page not found.")

    preview_url = f"/api/uploads/{upload_id}/page/1"
    thresholds = RiskThresholds(
        accept_max_risk=body.accept_max_risk,
        abstain_min_risk=body.abstain_min_risk,
    )

    if body.extracted_json is not None:
        is_manual = body.entry_mode == "manual"
        adapter = BYOEExtractionAdapter(doc_id=upload_id, payload=body.extracted_json)
        result = run_verification_pipeline(
            doc_id=upload_id,
            image_path=page_1,
            client=adapter,
            mode="B3",
            crops_dir=None,
            doc_image_url=preview_url,
            thresholds=thresholds,
            execution_mode="recorded",
            visual_verification_available=False,
        )
        result.trace.append(
            "[Manual Verification] Verified manually entered invoice values using deterministic arithmetic and cross-field rules. No AI extraction or visual confirmation was performed."
            if is_manual
            else "[BYOE] Verified user-supplied JSON using deterministic rules and constraint graph. Visual re-reading is unavailable without a live Patram 1.5 endpoint."
        )
    else:
        patram = PatramVLMClient()
        if not patram.is_configured:
            raise HTTPException(
                status_code=503,
                detail={
                    "code": "PATRAM_UNAVAILABLE",
                    "message": (
                        "Live Patram 1.5 inference is not configured (PATRAM_BASE_URL unset). "
                        "Use Bring Your Own Extraction mode to verify your own extracted JSON, "
                        "or switch to Explore Samples."
                    ),
                },
            )
        try:
            result = run_verification_pipeline(
                doc_id=upload_id,
                image_path=page_1,
                client=patram,
                mode=body.mode,
                crops_dir=doc_dir / "crops",
                doc_image_url=preview_url,
                thresholds=thresholds,
                execution_mode="live",
                visual_verification_available=True,
            )
        except Exception as exc:
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "EXTRACTION_UNREADABLE",
                    "message": (
                        f"Could not extract structured invoice fields from the uploaded document ({exc}). "
                        "Human review is required."
                    ),
                },
            ) from exc

    payload = result.model_dump()
    if body.delete_after_verify:
        delete_upload(upload_id, tok, UPLOAD_DIR)
    else:
        (doc_dir / "result.json").write_text(json.dumps(payload), encoding="utf-8")
    return payload


@app.get("/api/uploads/{upload_id}/result")
def get_upload_result(
    upload_id: str,
    token: str | None = Query(default=None),
    x_upload_token: str | None = Header(default=None),
    pramaan_upload_token: str | None = Cookie(default=None),
) -> dict[str, Any]:
    tok = _resolve_token(x_upload_token, token, pramaan_upload_token)
    try:
        _, doc_dir = load_authorized_upload(upload_id, tok, UPLOAD_DIR)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    res_path = doc_dir / "result.json"
    if not res_path.exists():
        raise HTTPException(status_code=404, detail="Verification has not been run for this upload yet.")
    return json.loads(res_path.read_text(encoding="utf-8"))


@app.delete("/api/uploads/{upload_id}")
def remove_upload(
    upload_id: str,
    token: str | None = Query(default=None),
    x_upload_token: str | None = Header(default=None),
    pramaan_upload_token: str | None = Cookie(default=None),
) -> dict[str, Any]:
    tok = _resolve_token(x_upload_token, token, pramaan_upload_token)
    try:
        delete_upload(upload_id, tok, UPLOAD_DIR)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"status": "deleted", "upload_id": upload_id}
