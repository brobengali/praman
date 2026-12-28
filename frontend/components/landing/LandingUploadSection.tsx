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

interface UploadedPreview {
  upload_id: string;
  access_token: string;
  filename: string;
  size_bytes: number;
  page_count: number;
  preview_url: string;
}

const ACCEPTED = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";
const MAX_BYTES = 10 * 1024 * 1024;

export function LandingUploadSection() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);

  const [patramLive, setPatramLive] = useState<boolean | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<UploadedPreview | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => {
        setPatramLive(Boolean(h?.patram_remote_configured));
      })
      .catch(() => setPatramLive(false));
  }, []);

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

    if (preview) {
      fetch(`/api/uploads/${preview.upload_id}?token=${encodeURIComponent(preview.access_token)}`, {
        method: "DELETE",
      }).catch(() => {});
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
      setPreview(data as UploadedPreview);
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
    await fetch(
      `/api/uploads/${prev.upload_id}?token=${encodeURIComponent(prev.access_token)}`,
      { method: "DELETE" }
    ).catch(() => {});
  };

  const handleVerify = async () => {
    if (!preview) return;
    if (!patramLive) {
      router.push("/workspace?tab=upload");
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/uploads/${preview.upload_id}/verify?token=${encodeURIComponent(preview.access_token)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "B4" }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.detail?.message ?? data?.detail ?? "Verification failed.");
      }
      router.push("/workspace?tab=samples");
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
            Upload a PDF, PNG, or JPG invoice to inspect mathematical consistency and field confidence.
          </p>
        </div>

        {patramLive === false && (
          <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-950">
            <span className="font-semibold">Live Patram GPU inference is not attached to this deployment.</span>{" "}
            You can still upload a file here to inspect its rendered pages, use{" "}
            <Link href="/workspace?tab=upload" className="font-semibold underline">
              Bring Your Own Extraction
            </Link>{" "}
            to verify your own JSON, or{" "}
            <Link href="/workspace" className="font-semibold underline">
              explore synthetic sample documents
            </Link>
            .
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
                    PDF, JPG, PNG · Max 10 MB (4.5 MB on Vercel serverless) · Up to 5 pages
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

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleVerify}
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
                      {patramLive ? "Verify Document" : "Continue in Workspace (BYOE)"}
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
