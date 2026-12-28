from __future__ import annotations

import hmac
import io
import json
import secrets
import shutil
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import pymupdf
from PIL import Image, ImageOps

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_PDF_PAGES = 5
MIN_DIM = 32
MAX_DIM = 12000
TARGET_MAX_SIDE = 2000
RETENTION_SECONDS = 900  # 15-minute automatic TTL cleanup


class UploadValidationError(ValueError):
    """Raised when an uploaded file fails format, size, page-count, or integrity checks."""


@dataclass
class UploadRecord:
    upload_id: str
    access_token: str
    filename: str
    mime_type: str
    size_bytes: int
    page_count: int
    width: int
    height: int
    created_at: float
    page_paths: list[Path]
    result_path: Path


def _detect_magic_format(data: bytes) -> str | None:
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    return None


def _enhance_and_resize_pil(img: Image.Image) -> Image.Image:
    """Correct EXIF orientation, validate dimensions, resize if oversized, and apply mild contrast polish."""
    img = ImageOps.exif_transpose(img).convert("RGB")
    w, h = img.size
    if w < MIN_DIM or h < MIN_DIM:
        raise UploadValidationError(f"Image dimensions too small ({w}x{h}); minimum is {MIN_DIM}x{MIN_DIM}px.")
    if w > MAX_DIM or h > MAX_DIM:
        raise UploadValidationError(f"Image dimensions too large ({w}x{h}); maximum is {MAX_DIM}x{MAX_DIM}px.")

    max_side = max(w, h)
    if max_side > TARGET_MAX_SIDE:
        scale = TARGET_MAX_SIDE / float(max_side)
        img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)

    # Mild OpenCV unsharp enhancement to improve readability of scanned receipts/invoices
    bgr = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)
    blur = cv2.GaussianBlur(bgr, (0, 0), 0.8)
    sharp = cv2.addWeighted(bgr, 1.15, blur, -0.15, 0)
    return Image.fromarray(cv2.cvtColor(sharp, cv2.COLOR_BGR2RGB))


def purge_expired_uploads(upload_root: Path, max_age_seconds: int = RETENTION_SECONDS) -> int:
    """Automatically remove temporary upload directories older than retention period."""
    if not upload_root.exists():
        return 0
    now = time.time()
    removed = 0
    for child in upload_root.iterdir():
        if not child.is_dir():
            continue
        meta_file = child / "meta.json"
        try:
            if meta_file.exists():
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
                created = float(meta.get("created_at", child.stat().st_mtime))
            else:
                created = child.stat().st_mtime
            if now - created > max_age_seconds:
                shutil.rmtree(child, ignore_errors=True)
                removed += 1
        except Exception:
            continue
    return removed


def process_and_store_upload(
    raw_bytes: bytes,
    filename: str,
    upload_root: Path,
) -> UploadRecord:
    """Validate actual file bytes, convert PDF/image pages, and store in an isolated temp folder."""
    purge_expired_uploads(upload_root)

    size_bytes = len(raw_bytes)
    if size_bytes == 0:
        raise UploadValidationError("Uploaded file is empty.")
    if size_bytes > MAX_UPLOAD_BYTES:
        raise UploadValidationError("File exceeds the 10 MB maximum upload size.")

    mime_type = _detect_magic_format(raw_bytes)
    if mime_type is None:
        raise UploadValidationError("Unsupported file format. Only valid PDF, PNG, JPG, or JPEG files are accepted.")

    pages: list[Image.Image] = []
    if mime_type == "application/pdf":
        try:
            pdf = pymupdf.open(stream=raw_bytes, filetype="pdf")
        except Exception as exc:
            raise UploadValidationError("Could not read PDF file; it may be corrupted.") from exc
        try:
            if pdf.needs_pass:
                raise UploadValidationError("Encrypted or password-protected PDFs are not supported.")
            if len(pdf) == 0:
                raise UploadValidationError("PDF contains zero pages.")
            if len(pdf) > MAX_PDF_PAGES:
                raise UploadValidationError(f"PDF has {len(pdf)} pages; maximum supported is {MAX_PDF_PAGES} pages.")
            mat = pymupdf.Matrix(2.0, 2.0)  # 144 DPI crisp render
            for page in pdf:
                pix = page.get_pixmap(matrix=mat, alpha=False)
                img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                pages.append(_enhance_and_resize_pil(img))
        finally:
            pdf.close()
    else:
        try:
            img = Image.open(io.BytesIO(raw_bytes))
            img.load()
            pages.append(_enhance_and_resize_pil(img))
        except UploadValidationError:
            raise
        except Exception as exc:
            raise UploadValidationError("Could not decode image file; it may be corrupted.") from exc

    upload_id = secrets.token_urlsafe(16)
    access_token = secrets.token_urlsafe(24)
    doc_dir = upload_root / upload_id
    doc_dir.mkdir(parents=True, exist_ok=True)

    page_paths: list[Path] = []
    for idx, p_img in enumerate(pages, start=1):
        out_p = doc_dir / f"page_{idx}.png"
        p_img.save(out_p, format="PNG")
        page_paths.append(out_p)

    w, h = pages[0].size
    created_at = time.time()
    result_path = doc_dir / "result.json"
    safe_name = Path(filename or "document").name[:120]

    meta = {
        "upload_id": upload_id,
        "access_token": access_token,
        "filename": safe_name,
        "mime_type": mime_type,
        "size_bytes": size_bytes,
        "page_count": len(page_paths),
        "width": w,
        "height": h,
        "created_at": created_at,
    }
    (doc_dir / "meta.json").write_text(json.dumps(meta), encoding="utf-8")

    return UploadRecord(
        upload_id=upload_id,
        access_token=access_token,
        filename=safe_name,
        mime_type=mime_type,
        size_bytes=size_bytes,
        page_count=len(page_paths),
        width=w,
        height=h,
        created_at=created_at,
        page_paths=page_paths,
        result_path=result_path,
    )


def load_authorized_upload(
    upload_id: str,
    access_token: str | None,
    upload_root: Path,
) -> tuple[dict[str, Any], Path]:
    """Enforce per-upload access token isolation and TTL."""
    purge_expired_uploads(upload_root)
    doc_dir = upload_root / upload_id
    meta_path = doc_dir / "meta.json"
    if not doc_dir.exists() or not meta_path.exists():
        raise FileNotFoundError("Upload not found or expired.")

    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    expected = str(meta.get("access_token", ""))
    if not access_token or not hmac.compare_digest(expected, access_token):
        raise PermissionError("Invalid or missing upload access token.")
    return meta, doc_dir


def delete_upload(upload_id: str, access_token: str | None, upload_root: Path) -> None:
    _, doc_dir = load_authorized_upload(upload_id, access_token, upload_root)
    shutil.rmtree(doc_dir, ignore_errors=True)
