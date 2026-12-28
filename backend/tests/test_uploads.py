from __future__ import annotations

import io
import json
from pathlib import Path

import pymupdf
from fastapi.testclient import TestClient
from PIL import Image

from backend.app import app


def _make_png_bytes(w: int = 400, h: int = 500) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (255, 255, 255)).save(buf, format="PNG")
    return buf.getvalue()


def _make_pdf_bytes(num_pages: int) -> bytes:
    doc = pymupdf.open()
    for i in range(num_pages):
        page = doc.new_page(width=400, height=500)
        page.insert_text((40, 60), f"Unseen Invoice Page {i + 1}")
    out = doc.tobytes()
    doc.close()
    return out


def test_upload_validation_and_token_isolation() -> None:
    client = TestClient(app)

    # 1. Invalid spoofed PDF
    r_bad = client.post("/api/uploads", files={"file": ("fake.pdf", b"not a pdf", "application/pdf")})
    assert r_bad.status_code == 400

    # 2. Corrupted PDF header
    r_corrupt = client.post("/api/uploads", files={"file": ("bad.pdf", b"%PDF-1.7\ncorrupt", "application/pdf")})
    assert r_corrupt.status_code == 400

    # 3. PDF > 5 pages rejected
    r_6pages = client.post("/api/uploads", files={"file": ("long.pdf", _make_pdf_bytes(6), "application/pdf")})
    assert r_6pages.status_code == 400
    assert "5 pages" in r_6pages.json()["detail"]

    # 4. Valid 2-page PDF accepted & token-isolated
    r_ok = client.post("/api/uploads", files={"file": ("unseen.pdf", _make_pdf_bytes(2), "application/pdf")})
    assert r_ok.status_code == 200
    meta = r_ok.json()
    assert meta["page_count"] == 2
    uid = meta["upload_id"]
    tok = meta["access_token"]

    # Missing/wrong token from an unauthenticated client -> 403
    anon_client = TestClient(app)
    assert anon_client.get(f"/api/uploads/{uid}/page/1").status_code == 403
    assert client.get(f"/api/uploads/{uid}/page/1?token=wrong").status_code == 403
    # Valid token -> 200
    assert client.get(f"/api/uploads/{uid}/page/1?token={tok}").status_code == 200
    assert client.get(f"/api/uploads/{uid}/page/2?token={tok}").status_code == 200

    # Delete removes upload
    r_del = client.delete(f"/api/uploads/{uid}?token={tok}")
    assert r_del.status_code == 200
    assert client.get(f"/api/uploads/{uid}/page/1?token={tok}").status_code == 404


def test_model_unavailability_and_byoe_verification(monkeypatch) -> None:
    monkeypatch.delenv("PATRAM_BASE_URL", raising=False)
    client = TestClient(app)

    r_up = client.post("/api/uploads", files={"file": ("camera.png", _make_png_bytes(), "image/png")})
    assert r_up.status_code == 200
    uid = r_up.json()["upload_id"]
    tok = r_up.json()["access_token"]

    # Without Patram endpoint and without BYOE -> 503 (never falls back to synthetic!)
    r_unavail = client.post(f"/api/uploads/{uid}/verify?token={tok}", json={"mode": "B4"})
    assert r_unavail.status_code == 503
    assert r_unavail.json()["detail"]["code"] == "PATRAM_UNAVAILABLE"

    # With BYOE JSON containing arithmetic error (12000 + 2160 != 141600)
    byoe_payload = {
        "vendor_name": "Acme Corp",
        "invoice_number": "EXT-99",
        "date": "2026-12-28",
        "line_items": [{"description": "Part", "quantity": 12, "unit_price": 1000, "line_total": 12000}],
        "subtotal": 12000,
        "tax_rate": 0.18,
        "gst_amount": 2160,
        "discount": 0,
        "total": 141600,
    }
    r_byoe = client.post(
        f"/api/uploads/{uid}/verify?token={tok}",
        json={"extracted_json": byoe_payload},
    )
    assert r_byoe.status_code == 200
    res = r_byoe.json()
    assert res["decision"] == "ABSTAIN"
    tot = next(f for f in res["fields"] if f["field"] == "invoice_total")
    assert tot["checks"]["arithmetic"] is False
    assert tot["checks"]["visual_consistency"] is False

    # Result is persisted until deleted
    r_get = client.get(f"/api/uploads/{uid}/result?token={tok}")
    assert r_get.status_code == 200
    assert r_get.json()["doc_id"] == uid

    client.delete(f"/api/uploads/{uid}?token={tok}")


def test_live_patram_upload_path(monkeypatch) -> None:
    monkeypatch.setenv("PATRAM_BASE_URL", "http://mock-patram-gpu.local/v1")

    def fake_chat_vision(self, image_path: Path, prompt: str) -> str:
        return json.dumps(
            {
                "vendor_name": "Live Extracted Vendor",
                "invoice_number": "LIVE-101",
                "date": "2026-12-28",
                "line_items": [{"description": "Motor", "quantity": 5, "unit_price": 2000, "line_total": 10000}],
                "subtotal": 10000,
                "tax_rate": 0.18,
                "gst_amount": 1800,
                "discount": 0,
                "total": 11800,
            }
        )

    from pramaan.patram_adapter import PatramVLMClient

    monkeypatch.setattr(PatramVLMClient, "_chat_vision", fake_chat_vision)

    client = TestClient(app)
    r_up = client.post("/api/uploads", files={"file": ("scan.png", _make_png_bytes(), "image/png")})
    assert r_up.status_code == 200
    uid = r_up.json()["upload_id"]
    tok = r_up.json()["access_token"]

    r_ver = client.post(
        f"/api/uploads/{uid}/verify?token={tok}",
        json={"mode": "B4", "delete_after_verify": True},
    )
    assert r_ver.status_code == 200
    data = r_ver.json()
    assert data["execution_mode"] == "live"
    assert data["decision"] == "ACCEPT"
    # delete_after_verify=True removed the temp upload immediately
    assert client.get(f"/api/uploads/{uid}/page/1?token={tok}").status_code == 404
