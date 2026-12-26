"use client";

import React from "react";
import { RefreshCw } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BenchmarkResponse } from "@/lib/types";

interface Props {
  data: BenchmarkResponse | null;
  loading: boolean;
  split: string;
  onSplitChange: (split: string) => void;
  onRefresh: () => void;
}

const MODE_LABELS: Record<string, string> = {
  B0: "B0 · Vanilla Patram",
  B1: "B1 · Improved Prompt",
  B2: "B2 · Majority Voting",
  B3: "B3 · Deterministic Graph",
  B4: "B4 · Full Pramaan",
};

export function BenchmarkView({ data, loading, split, onSplitChange, onRefresh }: Props) {
  const b4 = data?.baselines.find((b) => b.mode === "B4");
  const b0 = data?.baselines.find((b) => b.mode === "B0");

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      {/* Header & Controls */}
      <div className="flex items-center justify-between border-b border-zinc-200 pb-4">
        <div>
          <h2 className="text-base font-semibold text-zinc-900">
            Pramaan-Bench Evaluation &amp; Ablation Study
          </h2>
          <p className="text-xs text-zinc-500">
            SER = (Incorrect accepted fields / Total accepted fields) × 100 ·{" "}
            {data ? `${data.document_count} documents evaluated` : "Loading..."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={split}
            onChange={(e) => onSplitChange(e.target.value)}
            className="rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 focus:outline-none"
          >
            <option value="">All Splits (90 docs)</option>
            <option value="development">Development</option>
            <option value="calibration">Calibration</option>
            <option value="hidden_test">Hidden Test (Unseen Template)</option>
          </select>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded border border-zinc-900 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Running..." : "Re-run Suite"}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      {b4 && b0 && (
        <div className="grid grid-cols-5 gap-4">
          <div className="rounded-md border border-zinc-200 bg-white p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Silent Error Rate (B4)
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tabular-nums text-emerald-700">
                {b4.silent_error_rate.toFixed(2)}%
              </span>
              <span className="font-mono text-xs tabular-nums text-zinc-400">
                vs {b0.silent_error_rate.toFixed(2)}%
              </span>
            </div>
          </div>

          <div className="rounded-md border border-zinc-200 bg-white p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Silent Error Reduction
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-900">
              {b4.silent_error_reduction.toFixed(1)}%
            </div>
          </div>

          <div className="rounded-md border border-zinc-200 bg-white p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Automatic Coverage
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-900">
              {b4.automatic_coverage.toFixed(1)}%
            </div>
          </div>

          <div className="rounded-md border border-zinc-200 bg-white p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Accepted Field Acc.
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-900">
              {b4.accepted_field_accuracy.toFixed(2)}%
            </div>
          </div>

          <div className="rounded-md border border-zinc-200 bg-white p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Avg Inference Calls
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-900">
              {b4.avg_inference_calls.toFixed(2)}
              <span className="ml-1 text-xs font-normal text-zinc-400">/ doc</span>
            </div>
          </div>
        </div>
      )}

      {/* Baseline Comparison Table */}
      <div className="overflow-hidden rounded-md border border-zinc-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500">
            <tr>
              <th className="px-4 py-2.5 font-medium">Method</th>
              <th className="px-4 py-2.5 text-right font-medium">Field Acc.</th>
              <th className="px-4 py-2.5 text-right font-medium">SER (%) ↓</th>
              <th className="px-4 py-2.5 text-right font-medium">SER Reduction ↑</th>
              <th className="px-4 py-2.5 text-right font-medium">Coverage ↑</th>
              <th className="px-4 py-2.5 text-right font-medium">Error Recall ↑</th>
              <th className="px-4 py-2.5 text-right font-medium">False Corr. ↓</th>
              <th className="px-4 py-2.5 text-right font-medium">Calls / Doc</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {data?.baselines.map((row) => {
              const isB4 = row.mode === "B4";
              return (
                <tr key={row.mode} className={isB4 ? "bg-emerald-50/40 font-medium" : "hover:bg-zinc-50"}>
                  <td className="px-4 py-2.5 font-mono text-zinc-900">
                    {MODE_LABELS[row.mode] ?? row.mode}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-800">
                    {row.field_accuracy.toFixed(2)}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-900">
                    {row.silent_error_rate.toFixed(2)}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                    {row.silent_error_reduction.toFixed(1)}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-800">
                    {row.automatic_coverage.toFixed(1)}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-800">
                    {row.error_detection_recall.toFixed(1)}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-800">
                    {row.false_correction_rate.toFixed(2)}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-600">
                    {row.avg_inference_calls.toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Charts */}
      {data && (
        <div className="grid grid-cols-2 gap-6">
          <div className="rounded-md border border-zinc-200 bg-white p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-700">
              Silent Error Rate by Method (Lower is Better)
            </h3>
            <p className="mb-4 text-xs text-zinc-500">
              Comparing Vanilla Patram (B0) through Full Pramaan (B4)
            </p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.baselines}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                  <XAxis dataKey="mode" tick={{ fontSize: 12, fill: "#52525b" }} />
                  <YAxis tick={{ fontSize: 12, fill: "#52525b" }} unit="%" />
                  <Tooltip />
                  <Bar dataKey="silent_error_rate" name="SER (%)" fill="#18181b" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-md border border-zinc-200 bg-white p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-700">
              Risk–Coverage Trade-off Curve (B4)
            </h3>
            <p className="mb-4 text-xs text-zinc-500">
              Silent Error Rate (%) vs Automatic Coverage (%) across τ_accept
            </p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.risk_coverage_curve}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                  <XAxis
                    dataKey="coverage"
                    tick={{ fontSize: 12, fill: "#52525b" }}
                    unit="%"
                  />
                  <YAxis tick={{ fontSize: 12, fill: "#52525b" }} unit="%" />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="silent_error_rate"
                    name="SER (%)"
                    stroke="#b45309"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
