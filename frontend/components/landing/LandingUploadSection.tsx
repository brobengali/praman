"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Camera,
  FileText,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import { UPLOAD_SESSION_KEY, type UploadedDocMeta } from "@/components/UploadDocumentView";

const ACCEPTED = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";

interface Props {
  patramLive: boolean | null;
  maxUploadMb: number;
}

export function LandingUploadSection({ patramLive, maxUploadMb }: Props) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);

  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<UploadedDocMeta | null>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(UPLOAD_SESSION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as UploadedDocMeta;
        if (parsed?.upload_id && parsed?.preview_url) setPreview(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

  const maxBytes = Math.round(maxUploadMb * 1024 * 1024);

  const handleFile = async (file: File) => {
    setError(null);
    if (file.size === 0) {
      setError("Selected file is empty.");
      return;
    }
    if (file.size > maxBytes) {
      setError(`File exceeds the ${maxUploadMb} MB maximum upload limit for this deployment.`);
      return;
    }

    if (preview) {
      fetch(`/api/uploads/${preview.upload_id}`, { method: "DELETE" }).catch(() => {});
      sessionStorage.removeItem(UPLOAD_SESSION_KEY);
    }

    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/uploads", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(typeof data.detail === "string" ? data.detail : "Upload validation failed.");
      }
      const meta: UploadedDocMeta = {
        upload_id: data.upload_id,
        filename: data.filename,
        mime_type: data.mime_type,
        size_bytes: data.size_bytes,
        page_count: data.page_count,
        width: data.width,
        height: data.height,
        expires_in_seconds: data.expires_in_seconds,
        preview_url: data.preview_url,
      };
      sessionStorage.setItem(UPLOAD_SESSION_KEY, JSON.stringify(meta));
      setPreview(meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload document.");
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async () => {
    if (!preview) return;
    const prev = preview;
    setPreview(null);
    setError(null);
    sessionStorage.removeItem(UPLOAD_SESSION_KEY);
    await fetch(`/api/uploads/${prev.upload_id}`, { method: "DELETE" }).catch(() => {});
  };

  const handleContinue = async () => {
    if (!preview) return;
    if (!patramLive) {
      // Session is already persisted in sessionStorage + HttpOnly cookie
      router.push("/workspace?tab=upload");
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      const res = await fetch(`/api/uploads/${preview.upload_id}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "B4" }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail?.message ?? data?.detail ?? "Verification failed.");
      }
      router.push(`/workspace?tab=samples&uploadId=${encodeURIComponent(preview.upload_id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <section id="upload-section" className="border-t border-[#E4E7EC] bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-4xl px-4 sm:px-6">
        <div className="text-center">
          <h2 className="text-2xl font-semibold tracking-tight text-[#101828] sm:text-3xl">
            Verify your document
          </h2>
          <p className="mt-2 text-sm text-[#667085] sm:text-base">
            Preview your PDF or image invoice, enter printed values manually, or import extracted JSON.
          </p>
        </div>

        {patramLive === false && (
          <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-950">
            <span className="font-semibold">Automatic AI extraction is unavailable in this deployment.</span>{" "}
            Upload your document below to preview it and continue with{" "}
            <Link href="/workspace?tab=upload" className="font-semibold underline">
              Manual Invoice Verification or JSON Import
            </Link>
            .
            <details className="mt-2">
              <summary className="cursor-pointer font-medium text-amber-900 hover:underline">
                Technical details
              </summary>
              <p className="mt-1 text-amber-900">
                Requires a live Patram 1.5 GPU endpoint (<span className="font-mono">PATRAM_BASE_URL</span>).
                Pramaan never simulates extraction results for uploaded files.
              </p>
            </details>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-8">
          {!preview ? (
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
              className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 text-center transition-colors ${
                dragging
                  ? "border-[#087F5B] bg-[#ECFDF5]/40"
                  : "border-[#D0D5DD] bg-[#FAFAF8] hover:border-[#087F5B]/60"
              }`}
            >
              {uploading ? (
                <div className="flex flex-col items-center gap-2.5">
                  <Loader2 className="h-7 w-7 animate-spin text-[#087F5B]" />
                  <span className="text-sm font-medium text-[#101828]">
                    Validating and preparing document...
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#E4E7EC] bg-white">
                    <Upload className="h-5 w-5 text-[#087F5B]" />
                  </div>
                  <p className="mt-4 text-sm font-medium text-[#101828]">
                    Drag and drop your document here, or select a file
                  </p>
                  <p className="mt-1 text-xs text-[#667085]">
                    PDF, JPG, PNG · Max {maxUploadMb} MB · Up to 5 pages
                  </p>

                  <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-md bg-[#101828] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D2939] focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Select File
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-md border border-[#E4E7EC] bg-white px-4 py-2 text-xs font-medium text-[#101828] hover:bg-[#FAFAF8] focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Camera Capture
                    </button>
                  </div>

                  <input
                    ref={fileRef}
                    type="file"
                    accept={ACCEPTED}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFile(f);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                  <input
                    ref={cameraRef}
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
            <div className="flex flex-col items-center justify-between gap-6 rounded-xl border border-[#E4E7EC] bg-[#FAFAF8] p-5 sm:flex-row">
              <div className="flex items-center gap-4">
                <img
                  src={preview.preview_url}
                  alt={preview.filename}
                  className="h-24 w-20 rounded border border-[#E4E7EC] bg-white object-contain p-1"
                />
                <div>
                  <div className="text-sm font-semibold text-[#101828]">{preview.filename}</div>
                  <div className="mt-1 text-xs text-[#667085]">
                    {(preview.size_bytes / 1024).toFixed(1)} KB · {preview.page_count} page
                    {preview.page_count === 1 ? "" : "s"}
                  </div>
                  <button
                    type="button"
                    onClick={handleRemove}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove file
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleContinue}
                disabled={verifying}
                className="inline-flex items-center gap-2 rounded-md bg-[#087F5B] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#06694B] disabled:opacity-50"
              >
                {verifying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  <>
                    {patramLive ? "Verify Document" : "Verify in Workspace"}
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
