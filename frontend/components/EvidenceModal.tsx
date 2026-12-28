"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, RefreshCw, X } from "lucide-react";
import { VARIANT_LABELS } from "@/lib/labels";
import type { CounterfactualReading, EvidenceBackedField } from "@/lib/types";

interface Props {
  field: EvidenceBackedField | null;
  open: boolean;
  onClose: () => void;
}

function EvidenceImage({ cf }: { cf: CounterfactualReading }) {
  const [errored, setErrored] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  const primarySrc = cf.image_data_url || (cf.image_url ? `${cf.image_url}?r=${retryTick}` : null);

  if (!primarySrc || errored) {
    return (
      <div className="flex h-36 flex-col items-center justify-center gap-2 rounded border border-dashed border-zinc-300 bg-zinc-50 p-3 text-center">
        <AlertCircle className="h-5 w-5 text-zinc-400" />
        <span className="text-xs text-zinc-500">Preview unavailable</span>
        {cf.image_url && (
          <button
            type="button"
            onClick={() => {
              setErrored(false);
              setRetryTick((t) => t + 1);
            }}
            className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-36 items-center justify-center overflow-hidden rounded border border-zinc-200 bg-white p-2">
      <img
        src={primarySrc}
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
  );
}

export function EvidenceModal({ field, open, onClose }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !field) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="evidence-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-zinc-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
          <div>
            <h2 id="evidence-modal-title" className="text-base font-semibold text-zinc-900">
              Visual Evidence — {field.label}
            </h2>
            <p className="mt-0.5 text-sm text-zinc-600">
              Original extraction:{" "}
              <span className="font-mono font-medium text-zinc-900">{field.display_initial}</span>
              {" · "}
              Verified value:{" "}
              <span className="font-mono font-semibold text-zinc-900">{field.display_verified}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close evidence modal"
            className="rounded-md border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {field.counterfactuals.length === 0 ? (
            <div className="rounded-md border border-zinc-200 bg-zinc-50 p-6 text-center text-sm text-zinc-600">
              No cropped re-read previews were needed for this field.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {field.counterfactuals.map((cf) => (
                <div
                  key={cf.variant}
                  className="flex flex-col gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-800">
                      {VARIANT_LABELS[cf.variant] ?? cf.variant}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-zinc-500">
                      {(cf.confidence * 100).toFixed(0)}% confidence
                    </span>
                  </div>
                  <EvidenceImage cf={cf} />
                  <div className="flex items-center justify-between rounded bg-white px-2.5 py-1.5 border border-zinc-200">
                    <span className="text-xs text-zinc-500">Reading</span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-zinc-900">
                      {cf.raw_text}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {field.evidence && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3 text-xs text-zinc-500">
              <span>Page {field.evidence.page}</span>
              <span className="font-mono">
                Coordinates: [{field.evidence.bbox.join(", ")}]
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
