"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Eye, EyeOff, Maximize2, RefreshCw, ZoomIn, ZoomOut } from "lucide-react";
import { STATUS_LABELS, VARIANT_LABELS } from "@/lib/labels";
import type { CounterfactualReading, EvidenceBackedField, VerificationResult } from "@/lib/types";

interface Props {
  result: VerificationResult | null;
  loading?: boolean;
  selectedField: string | null;
  onSelectField: (field: string) => void;
  onOpenEvidenceModal: (field: EvidenceBackedField) => void;
}

const DOC_W = 840;
const DOC_H = 1080;

const STATUS_STROKE: Record<string, string> = {
  ACCEPTED: "rgba(21, 128, 61, 0.45)",
  CORRECTED: "#b45309",
  ABSTAINED: "#b91c1c",
  SOURCE_DISCREPANCY: "#b91c1c",
};

const STATUS_FILL: Record<string, string> = {
  ACCEPTED: "rgba(21, 128, 61, 0.05)",
  CORRECTED: "rgba(180, 83, 9, 0.14)",
  ABSTAINED: "rgba(185, 28, 28, 0.14)",
  SOURCE_DISCREPANCY: "rgba(185, 28, 28, 0.14)",
};

function CropThumb({ cf, onClick }: { cf: CounterfactualReading; onClick: () => void }) {
  const [errored, setErrored] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const src = cf.image_data_url || (cf.image_url ? `${cf.image_url}?r=${retryTick}` : null);

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col justify-between rounded border border-zinc-200 bg-zinc-50 p-2 text-left transition-colors hover:border-zinc-400 hover:bg-white"
    >
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <span className="truncate text-xs font-medium text-zinc-800">
          {VARIANT_LABELS[cf.variant] ?? cf.variant}
        </span>
        <span className="font-mono text-xs tabular-nums text-zinc-500">
          {(cf.confidence * 100).toFixed(0)}%
        </span>
      </div>
      {src && !errored ? (
        <div className="mb-1.5 flex h-12 items-center justify-center overflow-hidden rounded border border-zinc-200 bg-white">
          <img
            src={src}
            alt={VARIANT_LABELS[cf.variant] ?? cf.variant}
            onError={() => {
              if (cf.image_data_url && cf.image_url && retryTick === 0) {
                setRetryTick(1);
              } else {
                setErrored(true);
              }
            }}
            className="max-h-full max-w-full object-contain"
          />
        </div>
      ) : (
        <div className="mb-1.5 flex h-12 items-center justify-center rounded border border-dashed border-zinc-300 bg-white text-[11px] text-zinc-400">
          Preview unavailable
        </div>
      )}
      <div className="truncate font-mono text-xs font-semibold tabular-nums text-zinc-900">
        {cf.raw_text}
      </div>
    </button>
  );
}

export function DocumentCanvas({
  result,
  loading,
  selectedField,
  onSelectField,
  onOpenEvidenceModal,
}: Props) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [showBoxes, setShowBoxes] = useState(true);
  const [zoomMode, setZoomMode] = useState<"fit-width" | "fit-page" | "manual">("fit-width");
  const [zoom, setZoom] = useState<number>(0.75);
  const [imgError, setImgError] = useState(false);
  const [imgRetry, setImgRetry] = useState(0);

  const computeFitZoom = useCallback(
    (mode: "fit-width" | "fit-page") => {
      const el = viewportRef.current;
      if (!el) return;
      const pad = 40;
      const availW = Math.max(240, el.clientWidth - pad);
      const availH = Math.max(300, el.clientHeight - pad);
      if (mode === "fit-width") {
        const next = Math.min(1.25, Math.max(0.35, availW / DOC_W));
        setZoom(+next.toFixed(3));
      } else {
        const next = Math.min(1.25, Math.max(0.35, Math.min(availW / DOC_W, availH / DOC_H)));
        setZoom(+next.toFixed(3));
      }
    },
    []
  );

  // ResizeObserver keeps document fit-to-width / fit-to-page responsive
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || zoomMode === "manual") return;
    computeFitZoom(zoomMode);
    const ro = new ResizeObserver(() => {
      computeFitZoom(zoomMode);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [zoomMode, computeFitZoom]);

  // Reset image error state when switching documents
  useEffect(() => {
    setImgError(false);
    setImgRetry(0);
  }, [result?.doc_id]);

  // Automatically scroll to the selected field's bounding box
  useEffect(() => {
    if (!result || !selectedField || !viewportRef.current) return;
    const field = result.fields.find((f) => f.field === selectedField);
    if (!field?.evidence?.bbox) return;
    const [, y1, , y2] = field.evidence.bbox;
    const centerY = ((y1 + y2) / 2) * zoom;
    const el = viewportRef.current;
    const targetTop = Math.max(0, centerY - el.clientHeight / 2 + 24);
    el.scrollTo({ top: targetTop, behavior: "smooth" });
  }, [result, selectedField, zoom]);

  if (loading && !result) {
    return (
      <div className="flex h-full flex-col bg-[#F3F3F0] p-6">
        <div className="mx-auto h-full w-full max-w-2xl animate-pulse rounded border border-zinc-200 bg-white" />
      </div>
    );
  }

  if (!result) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-zinc-600">
        Select a document from the sidebar to inspect its verification results.
      </div>
    );
  }

  const activeField: EvidenceBackedField | undefined = result.fields.find(
    (f) => f.field === selectedField
  );

  return (
    <div className="flex h-full flex-col bg-[#F3F3F0]">
      {/* Canvas Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-2">
        <div className="flex items-center gap-2.5 text-xs text-zinc-600">
          <span className="font-mono font-semibold text-zinc-900">{result.doc_id}</span>
          <span className="text-zinc-300">|</span>
          <span>
            {result.doc_type === "gst_invoice" ? "GST Invoice" : "Purchase Order"}
          </span>
          <span className="hidden text-zinc-300 sm:inline">|</span>
          <span className="hidden tabular-nums sm:inline">
            {result.inference_calls} model call{result.inference_calls === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowBoxes((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            {showBoxes ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {showBoxes ? "Highlights On" : "Highlights Off"}
          </button>

          <button
            type="button"
            onClick={() => {
              setZoomMode("fit-width");
              computeFitZoom("fit-width");
            }}
            className={`rounded border px-2 py-1 text-xs font-medium ${
              zoomMode === "fit-width"
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            }`}
          >
            Fit Width
          </button>
          <button
            type="button"
            onClick={() => {
              setZoomMode("fit-page");
              computeFitZoom("fit-page");
            }}
            className={`rounded border px-2 py-1 text-xs font-medium ${
              zoomMode === "fit-page"
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            }`}
          >
            Fit Page
          </button>
          <button
            type="button"
            onClick={() => {
              setZoomMode("manual");
              setZoom(1);
            }}
            className={`rounded border px-2 py-1 text-xs font-medium ${
              zoomMode === "manual" && zoom === 1
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            }`}
          >
            Reset Zoom
          </button>

          <button
            type="button"
            onClick={() => {
              setZoomMode("manual");
              setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)));
            }}
            className="rounded border border-zinc-200 bg-white p-1 text-zinc-700 hover:bg-zinc-50"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-xs tabular-nums text-zinc-700">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              setZoomMode("manual");
              setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)));
            }}
            className="rounded border border-zinc-200 bg-white p-1 text-zinc-700 hover:bg-zinc-50"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Document Viewport */}
      <div ref={viewportRef} className="flex-1 overflow-auto p-5">
        {imgError ? (
          <div className="mx-auto flex max-w-md flex-col items-center justify-center gap-3 rounded-lg border border-zinc-200 bg-white p-8 text-center">
            <AlertCircle className="h-7 w-7 text-red-600" />
            <div className="text-sm font-medium text-zinc-900">
              Could not load document image
            </div>
            <p className="text-xs text-zinc-600">
              The document preview failed to load. You can retry fetching it from the backend.
            </p>
            <button
              type="button"
              onClick={() => {
                setImgError(false);
                setImgRetry((r) => r + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Image
            </button>
          </div>
        ) : (
          <div
            className="relative mx-auto border border-zinc-300 bg-white shadow-sm"
            style={{
              width: DOC_W * zoom,
              height: DOC_H * zoom,
            }}
          >
            <img
              src={`${result.image_url}?r=${imgRetry}`}
              alt={result.doc_id}
              onError={() => setImgError(true)}
              className="h-full w-full select-none object-contain"
              draggable={false}
            />
            {showBoxes && (
              <svg
                viewBox={`0 0 ${DOC_W} ${DOC_H}`}
                className="pointer-events-auto absolute inset-0 h-full w-full"
              >
                {result.fields.map((f) => {
                  if (!f.evidence?.bbox) return null;
                  const [x1, y1, x2, y2] = f.evidence.bbox;
                  const isSelected = f.field === selectedField;
                  const isAccepted = f.status === "ACCEPTED";
                  const stroke = STATUS_STROKE[f.status] ?? "#52525b";
                  const fill = isSelected
                    ? STATUS_FILL[f.status] ?? "rgba(24,24,27,0.08)"
                    : isAccepted
                      ? "transparent"
                      : STATUS_FILL[f.status] ?? "transparent";
                  return (
                    <g
                      key={f.field}
                      onClick={() => onSelectField(f.field)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={x1}
                        y={y1}
                        width={Math.max(4, x2 - x1)}
                        height={Math.max(4, y2 - y1)}
                        rx={3}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isSelected ? 3 : isAccepted ? 1 : 2}
                        strokeDasharray={isAccepted && !isSelected ? "3 2" : undefined}
                      />
                      {isSelected && (
                        <text
                          x={x1}
                          y={Math.max(16, y1 - 6)}
                          fill={stroke}
                          fontSize={12}
                          fontWeight={600}
                        >
                          {f.label} · {STATUS_LABELS[f.status]}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        )}
      </div>

      {/* Counterfactual Evidence Strip */}
      {activeField && activeField.counterfactuals.length > 0 && (
        <div className="shrink-0 border-t border-zinc-200 bg-white px-4 py-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-zinc-900">
              Visual Evidence — {activeField.label}
            </div>
            <button
              type="button"
              onClick={() => onOpenEvidenceModal(activeField)}
              className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
            >
              <Maximize2 className="h-3 w-3" />
              Enlarge Evidence
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {activeField.counterfactuals.map((cf) => (
              <CropThumb
                key={cf.variant}
                cf={cf}
                onClick={() => onOpenEvidenceModal(activeField)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
