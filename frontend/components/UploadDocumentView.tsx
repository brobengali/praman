"use client";

import React, { useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileText,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import type { VerificationResult } from "@/lib/types";

export interface UploadedDocMeta {
  upload_id: string;
  access_token: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  page_count: number;
  width: number;
  height: number;
  expires_in_seconds: number;
  preview_url: string;
}

interface Props {
  patramConfigured: boolean;
  onVerificationComplete: (result: VerificationResult, uploadMeta: UploadedDocMeta) => void;
  onSwitchToSamples: () => void;
}

const ACCEPTED_EXT = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";
const MAX_BYTES = 10 * 1024 * 1024;

const BYOE_TEMPLATE = `{
  "vendor_name": "",
  "invoice_number": "",
  "date": "2026-12-28",
  "gstin": "",
  "line_items": [
    {
      "description": "Item 1",
      "quantity": 1,
      "unit_price": 1000,
      "line_total": 1000
    }
  ],
  "subtotal": 1000,
  "tax_rate": 0.18,
  "gst_amount": 180,
  "discount": 0,
  "total": 1180
}`;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadDocumentView({
  patramConfigured,
  onVerificationComplete,
  onSwitchToSamples,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [dragging, setDragging] = useState(false);
  const [uploadMeta, setUploadMeta] = useState<UploadedDocMeta | null>(null);
  const [uploading, setUploading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [activeStage, setActiveStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Bring Your Own Extraction state (used when live Patram is unavailable)
  const [useByoe, setUseByoe] = useState(!patramConfigured);
  const [byoeJson, setByoeJson] = useState<string>(BYOE_TEMPLATE);
  const [deleteAfterVerify, setDeleteAfterVerify] = useState(false);

  const handleFile = async (file: File) => {
    setError(null);
    if (file.size === 0) {
      setError("Selected file is empty.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("File exceeds the 10 MB maximum upload limit.");
      return;
    }

    // Remove previous upload if replacing
    if (uploadMeta) {
      fetch(`/api/uploads/${uploadMeta.upload_id}?token=${encodeURIComponent(uploadMeta.access_token)}`, {
        method: "DELETE",
      }).catch(() => {});
    }

    setUploading(true);
    setActiveStage("Uploading document");
    try {
      const form = new FormData();
      form.append("file", file);

      setActiveStage("Preparing document");
      const res = await fetch("/api/uploads", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(typeof data.detail === "string" ? data.detail : "Failed to process uploaded document.");
      }
      setUploadMeta(data as UploadedDocMeta);
      setActiveStage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
      setActiveStage(null);
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async () => {
    if (!uploadMeta) return;
    const prev = uploadMeta;
    setUploadMeta(null);
    setError(null);
    await fetch(
      `/api/uploads/${prev.upload_id}?token=${encodeURIComponent(prev.access_token)}`,
      { method: "DELETE" }
    ).catch(() => {});
  };

  const handleVerify = async () => {
    if (!uploadMeta) return;
    setError(null);

    let parsedByoe: Record<string, unknown> | undefined;
    if (useByoe || !patramConfigured) {
      try {
        const obj = JSON.parse(byoeJson);
        if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
          throw new Error("Extracted JSON must be a JSON object.");
        }
        parsedByoe = obj as Record<string, unknown>;
      } catch (err) {
        setError(
          err instanceof Error
            ? `Invalid Extracted JSON: ${err.message}`
            : "Invalid Extracted JSON."
        );
        return;
      }
    }

    setVerifying(true);
    setActiveStage(
      parsedByoe
        ? "Validating mathematical relationships"
        : "Extracting values with Patram"
    );

    try {
      const res = await fetch(
        `/api/uploads/${uploadMeta.upload_id}/verify?token=${encodeURIComponent(
          uploadMeta.access_token
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: parsedByoe ? "B3" : "B4",
            extracted_json: parsedByoe ?? null,
            delete_after_verify: deleteAfterVerify,
          }),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        const detail = data?.detail;
        if (detail && typeof detail === "object" && detail.message) {
          throw new Error(detail.message);
        }
        throw new Error(typeof detail === "string" ? detail : `Verification failed (${res.status}).`);
      }

      setActiveStage("Generating verification results");
      onVerificationComplete(data as VerificationResult, uploadMeta);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setVerifying(false);
      setActiveStage(null);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900">
            Verify Your Own Document
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Upload a previously unseen invoice or purchase order (PDF, PNG, JPG, or JPEG · max 10 MB, 5 pages).
          </p>
        </div>
        <button
          type="button"
          onClick={onSwitchToSamples}
          className="rounded border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Explore Synthetic Samples
        </button>
      </div>

      {/* Live Patram Unavailable Banner + Bring Your Own Extraction Notice */}
      {!patramConfigured && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
          <div className="font-semibold">
            Live Patram 1.5 GPU inference is not configured on this server
          </div>
          <p className="mt-1">
            Pramaan never fakes extraction results or falls back to synthetic samples for uploaded
            documents. You can upload your document together with your extracted JSON below using{" "}
            <span className="font-semibold">Bring Your Own Extraction</span> mode to run genuine
            arithmetic, GSTIN, date-order, and constraint-graph verification.
          </p>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{error}</div>
        </div>
      )}

      {/* Drag and Drop Area OR Uploaded Preview */}
      {!uploadMeta ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) handleFile(f);
          }}
          className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-10 text-center transition-colors ${
            dragging
              ? "border-zinc-900 bg-zinc-100"
              : "border-zinc-300 bg-white hover:border-zinc-400"
          }`}
        >
          {uploading ? (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="h-8 w-8 animate-spin text-zinc-700" />
              <div className="text-sm font-medium text-zinc-900">{activeStage}</div>
              <p className="text-xs text-zinc-500">
                Validating file integrity, rendering pages, and normalizing orientation...
              </p>
            </div>
          ) : (
            <>
              <Upload className="h-8 w-8 text-zinc-500" />
              <div className="mt-3 text-sm font-semibold text-zinc-900">
                Drag and drop your invoice or purchase order here
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                Supports PDF (up to 5 pages), PNG, JPG, JPEG · Maximum 10 MB (4.5 MB limit on Vercel serverless)
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
                >
                  <FileText className="h-4 w-4" />
                  Choose File
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                >
                  <Camera className="h-4 w-4" />
                  Take Photo
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_EXT}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                  e.target.value = "";
                }}
                className="hidden"
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Preview Card */}
          <div className="rounded-lg border border-zinc-200 bg-white p-4 lg:col-span-5">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-zinc-900">
                  {uploadMeta.filename}
                </div>
                <div className="mt-0.5 text-xs text-zinc-500">
                  {formatBytes(uploadMeta.size_bytes)} · {uploadMeta.page_count} page
                  {uploadMeta.page_count === 1 ? "" : "s"} · {uploadMeta.width}×{uploadMeta.height}px
                </div>
              </div>
            </div>

            <div className="flex h-72 items-center justify-center overflow-hidden rounded border border-zinc-200 bg-zinc-50 p-2">
              <img
                src={uploadMeta.preview_url}
                alt={uploadMeta.filename}
                className="max-h-full max-w-full object-contain"
              />
            </div>

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={verifying}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Replace
              </button>
              <button
                type="button"
                onClick={handleRemove}
                disabled={verifying}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_EXT}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </div>
          </div>

          {/* Verification Controls & BYOE */}
          <div className="flex flex-col justify-between space-y-4 rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-7">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-zinc-900">
                  Verification Mode
                </span>
                {patramConfigured ? (
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-700">
                    <input
                      type="checkbox"
                      checked={useByoe}
                      onChange={(e) => setUseByoe(e.target.checked)}
                      className="rounded border-zinc-300"
                    />
                    Bring Your Own Extraction (JSON)
                  </label>
                ) : (
                  <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                    Bring Your Own Extraction
                  </span>
                )}
              </div>

              {(useByoe || !patramConfigured) && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="byoe-json-input"
                      className="text-xs font-medium text-zinc-700"
                    >
                      Extracted Invoice JSON (paste from your OCR / VLM)
                    </label>
                    <button
                      type="button"
                      onClick={() => setByoeJson(BYOE_TEMPLATE)}
                      className="text-xs font-medium text-zinc-600 underline hover:text-zinc-900"
                    >
                      Reset Template
                    </button>
                  </div>
                  <textarea
                    id="byoe-json-input"
                    rows={10}
                    value={byoeJson}
                    onChange={(e) => setByoeJson(e.target.value)}
                    className="w-full rounded border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs text-zinc-900 focus:border-zinc-900 focus:bg-white focus:outline-none"
                  />
                  <p className="mt-1.5 text-xs text-zinc-500">
                    Arithmetic, GSTIN, date order, and constraint checks run deterministically on
                    your JSON. Visual re-reading is marked unavailable without live Patram.
                  </p>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-zinc-600">
                <input
                  type="checkbox"
                  checked={deleteAfterVerify}
                  onChange={(e) => setDeleteAfterVerify(e.target.checked)}
                  className="rounded border-zinc-300"
                />
                Delete temporary file immediately after verification (otherwise auto-purged in 15 min)
              </label>

              {verifying && activeStage && (
                <div className="flex items-center gap-2.5 rounded border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs font-medium text-zinc-800">
                  <Loader2 className="h-4 w-4 animate-spin text-zinc-700" />
                  <span>{activeStage}...</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleVerify}
              disabled={verifying}
              className="inline-flex w-full items-center justify-center gap-2 rounded bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              {verifying ? "Verifying Document..." : "Verify Document"}
            </button>
          </div>
        </div>
      )}

      {/* Privacy Notice */}
      <div className="flex items-center gap-2 rounded border border-zinc-200 bg-white px-4 py-3 text-xs text-zinc-600">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
        <span>
          Uploaded documents are stored in isolated temporary storage with per-upload access tokens,
          never logged, and automatically deleted after 15 minutes or on removal.
        </span>
      </div>
    </div>
  );
}
