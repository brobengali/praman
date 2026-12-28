"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, SlidersHorizontal } from "lucide-react";
import type { VerificationResult } from "@/lib/types";

interface Props {
  result: VerificationResult | null;
  acceptMaxRisk: number;
  abstainMinRisk: number;
  onThresholdsChange: (acceptMax: number, abstainMin: number) => void;
}

const NODE_STYLE: Record<string, { bg: string; border: string; text: string }> = {
  valid: { bg: "#f0fdf4", border: "#16a34a", text: "#14532d" },
  corrected: { bg: "#fffbeb", border: "#d97706", text: "#78350f" },
  suspect: { bg: "#fef2f2", border: "#dc2626", text: "#7f1d1d" },
  violated: { bg: "#fef2f2", border: "#dc2626", text: "#7f1d1d" },
};

export function ConstraintGraphView({
  result,
  acceptMaxRisk,
  abstainMinRisk,
  onThresholdsChange,
}: Props) {
  if (!result) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        Select and verify a document to inspect its constraint graph.
      </div>
    );
  }

  const { constraint_graph } = result;
  const lineNodes = constraint_graph.nodes.filter((n) => n.id.startsWith("line_"));
  const summaryIds = ["subtotal", "gst_amount", "discount", "invoice_total"];
  const summaryNodes = summaryIds
    .map((id) => constraint_graph.nodes.find((n) => n.id === id))
    .filter((n): n is NonNullable<typeof n> => Boolean(n));

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 p-4 sm:p-6 lg:grid-cols-12">
      {/* Left: Constraint Graph */}
      <div className="rounded-md border border-zinc-200 bg-white p-5 lg:col-span-8">
        <div className="mb-4 flex items-center justify-between border-b border-zinc-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">
              Document Constraint Graph — {result.doc_id}
            </h2>
            <p className="text-xs text-zinc-500">
              NetworkX mathematical &amp; cross-field dependencies used for fault localization
            </p>
          </div>
          {constraint_graph.violated_constraints.length === 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" />
              All Constraints Satisfied
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-800">
              <AlertTriangle className="h-3.5 w-3.5" />
              {constraint_graph.violated_constraints.length} Violation(s)
            </span>
          )}
        </div>

        {/* Tier 1: Line Item Nodes */}
        <div className="mb-6">
          <div className="mb-2 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
            Layer 1 · Line-Item Inputs (Qᵢ × Pᵢ = Lineᵢ)
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {lineNodes.map((n) => {
              const st = NODE_STYLE[n.status] ?? NODE_STYLE.valid;
              return (
                <div
                  key={n.id}
                  style={{ backgroundColor: st.bg, borderColor: st.border, color: st.text }}
                  className="rounded border px-3 py-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">{n.label}</span>
                    <span className="font-mono text-[10px] uppercase">{n.status}</span>
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                    {n.value !== null ? n.value.toLocaleString("en-IN") : "—"}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Tier 2: Aggregation & Total Nodes */}
        <div className="mb-6">
          <div className="mb-2 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
            Layer 2 · Document Totals (Subtotal + GST − Discount = Total)
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {summaryNodes.map((n) => {
              const st = NODE_STYLE[n.status] ?? NODE_STYLE.valid;
              return (
                <div
                  key={n.id}
                  style={{ backgroundColor: st.bg, borderColor: st.border, color: st.text }}
                  className="rounded border px-3 py-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">{n.label}</span>
                    <span className="font-mono text-[10px] uppercase">{n.status}</span>
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                    ₹{n.value !== null ? n.value.toLocaleString("en-IN") : "—"}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Edge Table */}
        <div>
          <div className="mb-2 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
            Constraint Edges &amp; Residuals
          </div>
          <div className="overflow-x-auto rounded border border-zinc-200">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="bg-zinc-50 text-zinc-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Source</th>
                  <th className="px-3 py-2 font-medium">Target</th>
                  <th className="px-3 py-2 font-medium">Constraint</th>
                  <th className="px-3 py-2 font-medium text-right">Residual</th>
                  <th className="px-3 py-2 font-medium text-right">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {constraint_graph.edges.map((e, i) => (
                  <tr key={`${e.source}-${e.target}-${i}`} className="hover:bg-zinc-50">
                    <td className="px-3 py-1.5 font-mono text-zinc-700">{e.source}</td>
                    <td className="px-3 py-1.5 font-mono text-zinc-700">{e.target}</td>
                    <td className="px-3 py-1.5 text-zinc-600">{e.relation}</td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums text-zinc-800">
                      ₹{e.residual.toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                          e.satisfied
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {e.satisfied ? "PASS" : "FAIL"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Right: Selective Prediction Risk Calibration */}
      <div className="space-y-4 lg:col-span-4">
        <div className="rounded-md border border-zinc-200 bg-white p-5">
          <div className="mb-3 flex items-center gap-2 border-b border-zinc-100 pb-3">
            <SlidersHorizontal className="h-4 w-4 text-zinc-700" />
            <h3 className="text-sm font-semibold text-zinc-900">
              Selective Prediction Thresholds
            </h3>
          </div>
          <p className="mb-4 text-xs leading-relaxed text-zinc-500">
            Calibrate risk thresholds governing automatic acceptance versus human abstention.
            Changes re-evaluate the active document immediately.
          </p>

          <div className="space-y-4">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="font-medium text-zinc-700">Accept Max Risk (τ_accept)</span>
                <span className="font-mono tabular-nums text-zinc-900">
                  {acceptMaxRisk.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.55}
                step={0.05}
                value={acceptMaxRisk}
                onChange={(e) => onThresholdsChange(parseFloat(e.target.value), abstainMinRisk)}
                className="w-full accent-zinc-900"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="font-medium text-zinc-700">Abstain Min Risk (τ_abstain)</span>
                <span className="font-mono tabular-nums text-zinc-900">
                  {abstainMinRisk.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.40}
                max={0.95}
                step={0.05}
                value={abstainMinRisk}
                onChange={(e) => onThresholdsChange(acceptMaxRisk, parseFloat(e.target.value))}
                className="w-full accent-zinc-900"
              />
            </div>
          </div>

          <div className="mt-5 rounded border border-zinc-200 bg-zinc-50 p-3">
            <div className="text-xs font-medium text-zinc-700">Active Document Decision</div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="font-mono text-lg font-semibold text-zinc-900">
                {result.decision}
              </span>
              <span className="font-mono text-xs tabular-nums text-zinc-600">
                Max Risk: {result.overall_risk.toFixed(3)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
