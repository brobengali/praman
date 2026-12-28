"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, MinusCircle, X } from "lucide-react";
import { STATUS_LABELS } from "@/lib/labels";
import type { VerificationResult } from "@/lib/types";

interface Props {
  result: VerificationResult | null;
  open: boolean;
  onClose: () => void;
}

function CheckIcon({ val }: { val: boolean | null }) {
  if (val === null) {
    return (
      <span className="inline-flex items-center gap-1 text-zinc-500">
        <MinusCircle className="h-3.5 w-3.5 text-zinc-400" />
        Unchecked
      </span>
    );
  }
  if (val) {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Pass
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-red-700">
      <AlertCircle className="h-3.5 w-3.5" />
      Fail
    </span>
  );
}

export function CompareResultsModal({ result, open, onClose }: Props) {
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !result) return null;

  const changedOrUnresolved = result.fields.filter(
    (f) => f.status !== "ACCEPTED" || f.display_initial !== f.display_verified
  );
  const displayed = showAll || changedOrUnresolved.length === 0 ? result.fields : changedOrUnresolved;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-zinc-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-5 py-4">
          <div>
            <h2 id="compare-modal-title" className="text-base font-semibold text-zinc-900">
              Compare Results — Original Extraction vs. Pramaan ({result.doc_id})
            </h2>
            <p className="mt-0.5 text-xs text-zinc-600">
              Showing {displayed.length} of {result.fields.length} fields · Final decision:{" "}
              <span className="font-semibold text-zinc-900">{result.decision}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            {changedOrUnresolved.length > 0 && changedOrUnresolved.length < result.fields.length && (
              <button
                type="button"
                onClick={() => setShowAll((s) => !s)}
                className="rounded border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
              >
                {showAll ? "Show Changed & Unresolved Only" : `Show All (${result.fields.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close comparison modal"
              className="rounded-md border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto p-5">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Field</th>
                <th className="px-3 py-2.5 font-semibold">Original Extraction</th>
                <th className="px-3 py-2.5 font-semibold">Pramaan Verified</th>
                <th className="px-3 py-2.5 font-semibold">Arithmetic</th>
                <th className="px-3 py-2.5 font-semibold">Visual Check</th>
                <th className="px-3 py-2.5 font-semibold">Final Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {displayed.map((f) => {
                const changed = f.display_initial !== f.display_verified;
                return (
                  <tr key={f.field} className={changed ? "bg-amber-50/40" : ""}>
                    <td className="px-3 py-2.5 font-medium text-zinc-900">{f.label}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-zinc-600">
                      {changed ? (
                        <span className="line-through text-zinc-400">{f.display_initial}</span>
                      ) : (
                        f.display_initial
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold tabular-nums text-zinc-900">
                      {f.display_verified}
                    </td>
                    <td className="px-3 py-2.5">
                      <CheckIcon val={f.checks.arithmetic} />
                    </td>
                    <td className="px-3 py-2.5">
                      <CheckIcon val={f.checks.visual_consistency} />
                    </td>
                    <td className="px-3 py-2.5 font-medium text-zinc-800">
                      {STATUS_LABELS[f.status]}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
