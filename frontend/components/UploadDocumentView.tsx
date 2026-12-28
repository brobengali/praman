"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { formatInr } from "@/lib/labels";
import type { VerificationResult } from "@/lib/types";

export interface UploadedDocMeta {
  upload_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  page_count: number;
  width: number;
  height: number;
  expires_in_seconds: number;
  preview_url: string;
}

export const UPLOAD_SESSION_KEY = "pramaan_active_upload";

interface ManualLineItem {
  description: string;
  quantity: string;
  unit_price: string;
  line_total: string;
}

interface Props {
  patramConfigured: boolean;
  maxUploadMb?: number;
  onVerificationComplete: (result: VerificationResult, uploadMeta: UploadedDocMeta) => void;
  onSwitchToSamples: () => void;
}

const ACCEPTED_EXT = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";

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

function toPaise(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}

function toNum(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadDocumentView({
  patramConfigured,
  maxUploadMb = 10,
  onVerificationComplete,
  onSwitchToSamples,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [dragging, setDragging] = useState(false);
  const [uploadMeta, setUploadMeta] = useState<UploadedDocMeta | null>(null);
  const [activePage, setActivePage] = useState(1);
  const [uploading, setUploading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [activeStage, setActiveStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Three options: "auto" (only when patramConfigured), "manual", "json"
  const [entryOption, setEntryOption] = useState<"auto" | "manual" | "json">(
    patramConfigured ? "auto" : "manual"
  );
  const [byoeJson, setByoeJson] = useState<string>(BYOE_TEMPLATE);
  const [deleteAfterVerify, setDeleteAfterVerify] = useState(false);
  const [manualResult, setManualResult] = useState<VerificationResult | null>(null);

  // Manual Invoice Verification form state (user enters printed values independently)
  const [vendorName, setVendorName] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState("2026-12-28");
  const [lineItems, setLineItems] = useState<ManualLineItem[]>([
    { description: "", quantity: "1", unit_price: "", line_total: "" },
  ]);
  const [subtotalStr, setSubtotalStr] = useState("");
  const [gstRateStr, setGstRateStr] = useState("18");
  const [gstAmountStr, setGstAmountStr] = useState("");
  const [discountStr, setDiscountStr] = useState("0");
  const [grandTotalStr, setGrandTotalStr] = useState("");

  // Hydrate upload session from sessionStorage so user never re-uploads the same file
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(UPLOAD_SESSION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as UploadedDocMeta;
        if (parsed?.upload_id && parsed?.preview_url) {
          setUploadMeta(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (patramConfigured && entryOption === "manual" && !uploadMeta) {
      setEntryOption("auto");
    }
  }, [patramConfigured, entryOption, uploadMeta]);

  const maxBytes = Math.round(maxUploadMb * 1024 * 1024);

  // Decimal-safe (paise) expected calculations for Manual Entry
  const manualExpected = useMemo(() => {
    let lineSumPaise = 0;
    let hasLine = false;
    for (const item of lineItems) {
      const q = toNum(item.quantity);
      const up = toPaise(item.unit_price);
      if (q !== null && up !== null) {
        lineSumPaise += Math.round(q * up);
        hasLine = true;
      }
    }
    const enteredSubPaise = toPaise(subtotalStr);
    const baseSubPaise = enteredSubPaise ?? (hasLine ? lineSumPaise : null);
    const rate = toNum(gstRateStr) ?? 18;
    const expGstPaise = baseSubPaise !== null ? Math.round((baseSubPaise * rate) / 100) : null;
    const enteredGstPaise = toPaise(gstAmountStr);
    const discPaise = toPaise(discountStr) ?? 0;

    const subForTotal = enteredSubPaise ?? baseSubPaise;
    const gstForTotal = enteredGstPaise ?? expGstPaise;
    const expGrandPaise =
      subForTotal !== null && gstForTotal !== null ? subForTotal + gstForTotal - discPaise : null;

    const enteredTotalPaise = toPaise(grandTotalStr);
    const diffPaise =
      expGrandPaise !== null && enteredTotalPaise !== null
        ? Math.abs(expGrandPaise - enteredTotalPaise)
        : null;

    return {
      lineSum: hasLine ? lineSumPaise / 100 : null,
      expGst: expGstPaise !== null ? expGstPaise / 100 : null,
      expGrandTotal: expGrandPaise !== null ? expGrandPaise / 100 : null,
      enteredGrandTotal: enteredTotalPaise !== null ? enteredTotalPaise / 100 : null,
      diff: diffPaise !== null ? diffPaise / 100 : null,
    };
  }, [lineItems, subtotalStr, gstRateStr, gstAmountStr, discountStr, grandTotalStr]);

  const handleFile = async (file: File) => {
    setError(null);
    setManualResult(null);
    if (file.size === 0) {
      setError("Selected file is empty.");
      return;
    }
    if (file.size > maxBytes) {
      setError(`File exceeds the ${maxUploadMb} MB upload limit for this deployment.`);
      return;
    }

    if (uploadMeta) {
      fetch(`/api/uploads/${uploadMeta.upload_id}`, { method: "DELETE" }).catch(() => {});
      sessionStorage.removeItem(UPLOAD_SESSION_KEY);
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
      setUploadMeta(meta);
      setActivePage(1);
      sessionStorage.setItem(UPLOAD_SESSION_KEY, JSON.stringify(meta));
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
    setManualResult(null);
    setError(null);
    sessionStorage.removeItem(UPLOAD_SESSION_KEY);
    await fetch(`/api/uploads/${prev.upload_id}`, { method: "DELETE" }).catch(() => {});
  };

  const handleVerify = async () => {
    if (!uploadMeta) return;
    setError(null);
    setManualResult(null);

    let extractedPayload: Record<string, unknown> | null = null;
    let entryModeParam: string = "auto";

    if (entryOption === "json") {
      entryModeParam = "byoe";
      try {
        const obj = JSON.parse(byoeJson);
        if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
          throw new Error("Extracted JSON must be a JSON object.");
        }
        extractedPayload = obj as Record<string, unknown>;
      } catch (err) {
        setError(err instanceof Error ? `Invalid Extracted JSON: ${err.message}` : "Invalid Extracted JSON.");
        return;
      }
    } else if (entryOption === "manual") {
      entryModeParam = "manual";
      const normalizedItems = lineItems.map((it, idx) => ({
        description: it.description.trim() || `Item ${idx + 1}`,
        quantity: toNum(it.quantity),
        unit_price: toNum(it.unit_price),
        line_total: toNum(it.line_total),
      }));
      extractedPayload = {
        vendor_name: vendorName.trim() || "Manual Entry",
        invoice_number: invoiceNumber.trim() || uploadMeta.filename,
        date: invoiceDate,
        line_items: normalizedItems,
        subtotal: toNum(subtotalStr),
        tax_rate: (toNum(gstRateStr) ?? 18) / 100,
        gst_amount: toNum(gstAmountStr),
        discount: toNum(discountStr) ?? 0,
        total: toNum(grandTotalStr),
      };
    }

    setVerifying(true);
    setActiveStage(
      entryOption === "auto"
        ? "Extracting values with Patram"
        : "Validating mathematical relationships"
    );

    try {
      const res = await fetch(`/api/uploads/${uploadMeta.upload_id}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: entryOption === "auto" ? "B4" : "B3",
          extracted_json: extractedPayload,
          entry_mode: entryModeParam,
          delete_after_verify: deleteAfterVerify,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const detail = data?.detail;
        if (detail && typeof detail === "object" && detail.message) {
          throw new Error(detail.message);
        }
        throw new Error(typeof detail === "string" ? detail : `Verification failed (${res.status}).`);
      }

      setActiveStage("Generating verification results");
      if (deleteAfterVerify) {
        sessionStorage.removeItem(UPLOAD_SESSION_KEY);
      }
      if (entryOption === "manual") {
        setManualResult(data as VerificationResult);
      } else {
        onVerificationComplete(data as VerificationResult, uploadMeta);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setVerifying(false);
      setActiveStage(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900">
            Verify Your Own Document
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Preview your document, enter invoice values manually, or import extracted JSON (max {maxUploadMb} MB, 5 pages).
          </p>
        </div>
        <button
          type="button"
          onClick={onSwitchToSamples}
          className="rounded border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Explore Sample Documents
        </button>
      </div>

      {/* Customer-friendly explanation + expandable technical details */}
      {!patramConfigured && (
        <div className="rounded-md border border-amber-200 bg-amber-50/80 p-4 text-xs leading-relaxed text-amber-950">
          <div className="font-semibold">
            Automatic AI reading is currently unavailable in this deployment
          </div>
          <p className="mt-1">
            You can upload your document below to preview it, enter its printed values manually
            for instant calculation checks, or import extracted JSON from another tool.
          </p>
          <details className="mt-2">
            <summary className="cursor-pointer font-medium text-amber-900 hover:underline">
              Technical &amp; infrastructure details
            </summary>
            <p className="mt-1.5 text-amber-900">
              Live Patram 1.5 VLM extraction requires a connected GPU inference endpoint
              (<span className="font-mono">PATRAM_BASE_URL</span>). Pramaan never fabricates
              extractions or substitutes synthetic benchmark data for uploaded files.
            </p>
          </details>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{error}</div>
        </div>
      )}

      {/* Drag and Drop Area OR Uploaded Workspace */}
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
                Supports PDF (up to 5 pages), PNG, JPG, JPEG · Maximum {maxUploadMb} MB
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
          {/* Document Preview Card */}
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

            <div className="flex h-80 items-center justify-center overflow-hidden rounded border border-zinc-200 bg-zinc-50 p-2">
              <img
                src={`/api/uploads/${uploadMeta.upload_id}/page/${activePage}`}
                alt={`${uploadMeta.filename} page ${activePage}`}
                className="max-h-full max-w-full object-contain"
              />
            </div>

            {uploadMeta.page_count > 1 && (
              <div className="mt-2 flex items-center justify-center gap-1.5">
                {Array.from({ length: uploadMeta.page_count }, (_, idx) => idx + 1).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setActivePage(p)}
                    className={`rounded border px-2 py-0.5 text-xs font-medium ${
                      activePage === p
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-700"
                    }`}
                  >
                    Page {p}
                  </button>
                ))}
              </div>
            )}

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

          {/* Three Verification Options */}
          <div className="flex flex-col justify-between space-y-4 rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-7">
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 p-1">
                {patramConfigured && (
                  <button
                    type="button"
                    onClick={() => setEntryOption("auto")}
                    className={`rounded px-3 py-1.5 text-xs font-medium ${
                      entryOption === "auto"
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-600 hover:text-zinc-900"
                    }`}
                  >
                    Automatic Extraction
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEntryOption("manual")}
                  className={`rounded px-3 py-1.5 text-xs font-medium ${
                    entryOption === "manual"
                      ? "bg-white text-zinc-900 shadow-sm"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  Enter Invoice Values
                </button>
                <button
                  type="button"
                  onClick={() => setEntryOption("json")}
                  className={`rounded px-3 py-1.5 text-xs font-medium ${
                    entryOption === "json"
                      ? "bg-white text-zinc-900 shadow-sm"
                      : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  Import Extracted JSON
                </button>
              </div>

              {entryOption === "manual" && (
                <div className="space-y-3">
                  <div className="rounded border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-700">
                    <span className="font-semibold">Manual Verification:</span> Enter the printed
                    values as shown on your document. Pramaan will not overwrite your entries or
                    claim AI extraction.
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">Vendor name</label>
                      <input
                        type="text"
                        value={vendorName}
                        onChange={(e) => setVendorName(e.target.value)}
                        placeholder="e.g. Bharat Precision"
                        className="mt-1 w-full rounded border border-zinc-200 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">Invoice number</label>
                      <input
                        type="text"
                        value={invoiceNumber}
                        onChange={(e) => setInvoiceNumber(e.target.value)}
                        placeholder="e.g. INV-104"
                        className="mt-1 w-full rounded border border-zinc-200 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">Invoice date</label>
                      <input
                        type="date"
                        value={invoiceDate}
                        onChange={(e) => setInvoiceDate(e.target.value)}
                        className="mt-1 w-full rounded border border-zinc-200 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  {/* Line Items */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-800">Line Items</span>
                      <button
                        type="button"
                        onClick={() =>
                          setLineItems((prev) => [
                            ...prev,
                            { description: "", quantity: "1", unit_price: "", line_total: "" },
                          ])
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Line Item
                      </button>
                    </div>
                    {lineItems.map((it, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-1.5">
                        <input
                          type="text"
                          placeholder="Description"
                          value={it.description}
                          onChange={(e) => {
                            const next = [...lineItems];
                            next[idx].description = e.target.value;
                            setLineItems(next);
                          }}
                          className="col-span-5 rounded border border-zinc-200 px-2 py-1 text-xs"
                        />
                        <input
                          type="text"
                          placeholder="Qty"
                          value={it.quantity}
                          onChange={(e) => {
                            const next = [...lineItems];
                            next[idx].quantity = e.target.value;
                            setLineItems(next);
                          }}
                          className="col-span-2 rounded border border-zinc-200 px-2 py-1 font-mono text-xs"
                        />
                        <input
                          type="text"
                          placeholder="Unit Price"
                          value={it.unit_price}
                          onChange={(e) => {
                            const next = [...lineItems];
                            next[idx].unit_price = e.target.value;
                            setLineItems(next);
                          }}
                          className="col-span-2 rounded border border-zinc-200 px-2 py-1 font-mono text-xs"
                        />
                        <input
                          type="text"
                          placeholder="Line Total"
                          value={it.line_total}
                          onChange={(e) => {
                            const next = [...lineItems];
                            next[idx].line_total = e.target.value;
                            setLineItems(next);
                          }}
                          className="col-span-2 rounded border border-zinc-200 px-2 py-1 font-mono text-xs"
                        />
                        {lineItems.length > 1 && (
                          <button
                            type="button"
                            aria-label="Remove line item"
                            onClick={() =>
                              setLineItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="col-span-1 flex items-center justify-center rounded border border-zinc-200 text-zinc-500 hover:text-red-700"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Totals */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">Subtotal</label>
                      <input
                        type="text"
                        value={subtotalStr}
                        onChange={(e) => setSubtotalStr(e.target.value)}
                        placeholder="12000"
                        className="mt-1 w-full rounded border border-zinc-200 px-2 py-1 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">GST rate (%)</label>
                      <input
                        type="text"
                        value={gstRateStr}
                        onChange={(e) => setGstRateStr(e.target.value)}
                        className="mt-1 w-full rounded border border-zinc-200 px-2 py-1 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">GST amount</label>
                      <input
                        type="text"
                        value={gstAmountStr}
                        onChange={(e) => setGstAmountStr(e.target.value)}
                        placeholder="2160"
                        className="mt-1 w-full rounded border border-zinc-200 px-2 py-1 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">Discount</label>
                      <input
                        type="text"
                        value={discountStr}
                        onChange={(e) => setDiscountStr(e.target.value)}
                        className="mt-1 w-full rounded border border-zinc-200 px-2 py-1 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">
                        Printed grand total
                      </label>
                      <input
                        type="text"
                        value={grandTotalStr}
                        onChange={(e) => setGrandTotalStr(e.target.value)}
                        placeholder="14160"
                        className="mt-1 w-full rounded border border-zinc-200 px-2 py-1 font-mono text-xs font-semibold"
                      />
                    </div>
                  </div>
                </div>
              )}

              {entryOption === "json" && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="byoe-json-input"
                      className="text-xs font-medium text-zinc-700"
                    >
                      Extracted Invoice JSON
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
              {verifying
                ? "Verifying Document..."
                : entryOption === "manual"
                  ? "Verify Entered Values"
                  : "Verify Document"}
            </button>

            {/* Manual Verification Result Card */}
            {manualResult && (
              <div className="space-y-3 rounded-md border border-zinc-200 bg-zinc-50 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-900">
                    Manual Verification Result
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 font-semibold ${
                      manualResult.decision === "ACCEPT"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-red-200 bg-red-50 text-red-800"
                    }`}
                  >
                    {manualResult.decision === "ACCEPT"
                      ? "Recommended: Accept"
                      : "Recommended: Human Review"}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded border border-zinc-200 bg-white p-2.5">
                  <div>
                    <div className="text-zinc-500">Expected Total</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-900">
                      {manualExpected.expGrandTotal !== null
                        ? formatInr(manualExpected.expGrandTotal)
                        : "Not available"}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500">Entered Total</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-900">
                      {manualExpected.enteredGrandTotal !== null
                        ? formatInr(manualExpected.enteredGrandTotal)
                        : "Not available"}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500">Difference</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-900">
                      {manualExpected.diff !== null ? formatInr(manualExpected.diff) : "—"}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div>
                    <span className="font-semibold text-emerald-800">Passed checks: </span>
                    {manualResult.fields
                      .filter((f) => f.checks.arithmetic === true)
                      .map((f) => f.label)
                      .join(", ") || "None"}
                  </div>
                  <div>
                    <span className="font-semibold text-red-800">Failed checks: </span>
                    {manualResult.constraint_graph.violated_constraints.join("; ") || "None"}
                  </div>
                  <p className="pt-1 text-zinc-600">
                    Manual Verification only validates mathematical consistency of your entered
                    figures; no AI extraction or visual confirmation was performed.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Privacy Notice */}
      <div className="flex items-center gap-2 rounded border border-zinc-200 bg-white px-4 py-3 text-xs text-zinc-600">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
        <span>
          Uploaded documents are isolated with HttpOnly session cookies, never exposed in URLs,
          never logged, and automatically deleted after 15 minutes or on removal.
        </span>
      </div>
    </div>
  );
}
