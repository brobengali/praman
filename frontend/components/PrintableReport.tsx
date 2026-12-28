"use client";

import React from "react";
import { EXECUTION_MODE_META, STATUS_LABELS } from "@/lib/labels";
import type { VerificationResult } from "@/lib/types";

interface Props {
  result: VerificationResult | null;
}

export function PrintableReport({ result }: Props) {
  if (!result) return null;

  const execMode = result.execution_mode ?? "synthetic";
  const execMeta = EXECUTION_MODE_META[execMode];

  return (
    <div id="printable-report" className="hidden print:block p-6 text-zinc-900">
      <div className="border-b-2 border-zinc-900 pb-3">
        <div className="flex items-baseline justify-between">
          <h1 className="text-xl font-bold">Pramaan Verification Report</h1>
          <span className="font-mono text-xs">{result.doc_id}</span>
        </div>
        <div className="mt-1 flex flex-wrap gap-4 text-xs text-zinc-600">
          <span>Execution Mode: {execMeta.label}</span>
          <span>Pipeline: {result.mode}</span>
          <span>Decision: {result.decision}</span>
          <span>Verification Time: {result.latency_ms.toFixed(1)} ms</span>
          <span>Inference Calls: {result.inference_calls}</span>
        </div>
      </div>

      <table className="mt-5 w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-zinc-300 bg-zinc-100">
            <th className="p-2 font-semibold">Field</th>
            <th className="p-2 font-semibold">Original Value</th>
            <th className="p-2 font-semibold">Verified Value</th>
            <th className="p-2 font-semibold">Difference</th>
            <th className="p-2 font-semibold">Checks</th>
            <th className="p-2 font-semibold">Status</th>
            <th className="p-2 font-semibold">Evidence</th>
          </tr>
        </thead>
        <tbody>
          {result.fields.map((f) => {
            const diff =
              typeof f.initial_value === "number" && typeof f.verified_value === "number"
                ? Math.abs(f.initial_value - f.verified_value)
                : 0;
            const failed: string[] = [];
            if (f.checks.arithmetic === false) failed.push("Arithmetic");
            if (f.checks.visual_consistency === false) failed.push("Visual");
            if (f.checks.cross_field === false) failed.push("Cross-field");
            const checkSummary =
              f.checks.arithmetic === null
                ? "Unchecked"
                : failed.length === 0
                  ? "All Passed"
                  : `Failed: ${failed.join(", ")}`;

            return (
              <tr key={f.field} className="border-b border-zinc-200">
                <td className="p-2 font-medium">{f.label}</td>
                <td className="p-2 font-mono">{f.display_initial}</td>
                <td className="p-2 font-mono font-semibold">{f.display_verified}</td>
                <td className="p-2 font-mono">{diff > 0 ? diff.toLocaleString("en-IN") : "—"}</td>
                <td className="p-2">{checkSummary}</td>
                <td className="p-2">{STATUS_LABELS[f.status]}</td>
                <td className="p-2 font-mono">
                  {f.evidence ? `P${f.evidence.page} [${f.evidence.bbox.join(",")}]` : "Unavailable"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {result.trace.length > 0 && (
        <div className="mt-5">
          <h2 className="text-sm font-semibold">Verification History</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-zinc-700">
            {result.trace.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
