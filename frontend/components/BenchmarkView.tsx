"use client";

import React from "react";
import { AlertCircle, Info, RefreshCw } from "lucide-react";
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
import { EXECUTION_MODE_META, MODE_LABELS } from "@/lib/labels";
import type { BenchmarkResponse } from "@/lib/types";

interface Props {
  data: BenchmarkResponse | null;
  loading: boolean;
  error: string | null;
  split: string;
  onSplitChange: (split: string) => void;
  onRefresh: () => void;
}

export function BenchmarkView({ data, loading, error, split, onSplitChange, onRefresh }: Props) {
  const b4 = data?.baselines.find((b) => b.mode === "B4");
  const b3 = data?.baselines.find((b) => b.mode === "B3");
  const b0 = data?.baselines.find((b) => b.mode === "B0");

  const execMode = data?.execution_mode ?? "synthetic";
  const execMeta = EXECUTION_MODE_META[execMode];
  const counts = data?.split_counts;
  const totalDocs = data?.total_dataset_documents ?? counts?.all ?? data?.document_count ?? 0;

  const b3ToB4CovDelta =
    b4 && b3 ? +(b4.automatic_coverage - b3.automatic_coverage).toFixed(2) : null;
  const reviewRate = b4 ? +(100 - b4.automatic_coverage).toFixed(1) : null;
  const correctionAccuracy = b4 ? +(100 - b4.false_correction_rate).toFixed(2) : null;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-semibold text-zinc-900">
              {execMode === "live"
                ? "Live Patram 1.5 Benchmark"
                : "Synthetic Stress Benchmark"}{" "}
              ({data?.dataset_type ?? "synthetic_stress_bench"} · {execMeta.label})
            </h2>
            <span
              className={`rounded border px-2 py-0.5 text-xs font-medium ${execMeta.badgeClass}`}
            >
              {execMeta.label}
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-600">
            {data
              ? `Evaluated ${data.document_count} documents (${b4?.total_fields ?? 0} fields) · Dataset: ${data.dataset_type ?? "synthetic_stress_bench"}`
              : "Loading benchmark evaluation..."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={split}
            onChange={(e) => onSplitChange(e.target.value)}
            aria-label="Filter benchmark split"
            className="rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 focus:outline-none"
          >
            <option value="">All Splits ({totalDocs} docs)</option>
            <option value="development">
              Development{counts ? ` (${counts.development} docs)` : ""}
            </option>
            <option value="calibration">
              Calibration{counts ? ` (${counts.calibration} docs)` : ""}
            </option>
            <option value="hidden_test">
              Held-Out Test — Unseen Template{counts ? ` (${counts.hidden_test} docs)` : ""}
            </option>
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

      {/* Synthetic vs Live Model Disclosure */}
      <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div className="leading-relaxed">
          <span className="font-semibold">Synthetic Stress Testing vs. Live Model Evaluation:</span>{" "}
          These metrics measure Pramaan&apos;s verification, constraint localization, and selective
          prediction pipeline on synthetic invoices/POs under deterministic{" "}
          <span className="font-mono">{execMode}</span> fixtures. Live Patram 1.5 GPU inference
          accuracy will differ based on real-world scan noise and model weights.
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="rounded border border-red-300 bg-white px-3 py-1 text-xs font-medium text-red-900 hover:bg-red-50"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !data && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-28 animate-pulse rounded-md border border-zinc-200 bg-white" />
          ))}
        </div>
      )}

      {/* KPI Strip with Plain-English Explanations */}
      {b4 && b0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-zinc-200 bg-white p-4">
            <div className="text-xs font-semibold text-zinc-700">Silent Error Rate (B4)</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tabular-nums text-emerald-700">
                {b4.silent_error_rate.toFixed(2)}%
              </span>
              <span className="font-mono text-xs tabular-nums text-zinc-400">
                vs {b0.silent_error_rate.toFixed(2)}% (B0)
              </span>
            </div>
            <p className="mt-1.5 text-xs text-zinc-500">
              Share of automatically accepted fields that are actually wrong. Lower is safer.
            </p>
          </div>

          <div className="rounded-md border border-zinc-200 bg-white p-4">
            <div className="text-xs font-semibold text-zinc-700">Automatic Coverage</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tabular-nums text-zinc-900">
                {b4.automatic_coverage.toFixed(1)}%
              </span>
              {reviewRate !== null && (
                <span className="font-mono text-xs tabular-nums text-zinc-500">
                  ({reviewRate}% review rate)
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs text-zinc-500">
              Fields accepted automatically vs. {reviewRate ?? "—"}% routed to human review.
            </p>
          </div>

          <div className="rounded-md border border-zinc-200 bg-white p-4">
            <div className="text-xs font-semibold text-zinc-700">Correction Accuracy</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tabular-nums text-zinc-900">
                {correctionAccuracy !== null ? `${correctionAccuracy.toFixed(2)}%` : "—"}
              </span>
              {typeof b4.successful_corrections === "number" &&
                typeof b4.attempted_corrections === "number" && (
                  <span className="font-mono text-xs tabular-nums text-zinc-500">
                    ({b4.successful_corrections} / {b4.attempted_corrections} corrections)
                  </span>
                )}
            </div>
            <p className="mt-1.5 text-xs text-zinc-500">
              Share of Pramaan&apos;s automatic corrections that succeeded without a false change (false correction rate: {b4.false_correction_rate.toFixed(2)}%).
            </p>
          </div>

          <div className="rounded-md border border-zinc-200 bg-white p-4">
            <div className="text-xs font-semibold text-zinc-700">Accepted Field Accuracy</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-900">
              {b4.accepted_field_accuracy.toFixed(2)}%
            </div>
            <p className="mt-1.5 text-xs text-zinc-500">
              Accuracy specifically among fields Pramaan marks as safe to accept automatically.
            </p>
          </div>
        </div>
      )}

      {/* B3 vs B4 Dynamic Comparison Callout */}
      {b3 && b4 && b3ToB4CovDelta !== null && (
        <div className="rounded-md border border-zinc-200 bg-white p-4 text-sm text-zinc-700">
          <span className="font-semibold text-zinc-900">Why Targeted Re-extraction (B4) Matters:</span>{" "}
          Deterministic rules alone (<span className="font-mono">B3</span>) achieve{" "}
          <span className="font-mono font-semibold">{b3.silent_error_rate.toFixed(2)}%</span>{" "}
          Silent Error Rate at{" "}
          <span className="font-mono font-semibold">{b3.automatic_coverage.toFixed(2)}%</span>{" "}
          coverage. Adding targeted crop re-extraction (<span className="font-mono">B4</span>)
          recovers{" "}
          <span className="font-mono font-semibold text-emerald-700">
            {b3ToB4CovDelta >= 0 ? `+${b3ToB4CovDelta.toFixed(2)}%` : `${b3ToB4CovDelta.toFixed(2)}%`}
          </span>{" "}
          additional automatic coverage (reaching{" "}
          <span className="font-mono font-semibold">{b4.automatic_coverage.toFixed(2)}%</span>) at{" "}
          <span className="font-mono font-semibold">{b4.avg_inference_calls.toFixed(2)}</span>{" "}
          average calls per document.
        </div>
      )}

      {/* Baseline Comparison Table */}
      <div className="overflow-x-auto rounded-md border border-zinc-200 bg-white">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Method</th>
              <th className="px-4 py-2.5 text-right font-semibold">Field Acc.</th>
              <th className="px-4 py-2.5 text-right font-semibold">SER (%) ↓</th>
              <th className="px-4 py-2.5 text-right font-semibold">SER Reduction ↑</th>
              <th className="px-4 py-2.5 text-right font-semibold">Coverage ↑</th>
              <th className="px-4 py-2.5 text-right font-semibold">Error Recall ↑</th>
              <th className="px-4 py-2.5 text-right font-semibold">False Corr. ↓</th>
              <th className="px-4 py-2.5 text-right font-semibold">Calls / Doc</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {data?.baselines.map((row) => {
              const isB4 = row.mode === "B4";
              return (
                <tr key={row.mode} className={isB4 ? "bg-emerald-50/40 font-medium" : "hover:bg-zinc-50"}>
                  <td className="px-4 py-2.5 text-zinc-900">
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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-md border border-zinc-200 bg-white p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-700">
              Silent Error Rate by Method (Lower is Better)
            </h3>
            <p className="mb-4 text-xs text-zinc-500">
              Comparing Standard Extraction (B0) through Full Pramaan (B4)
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
              Silent Error Rate (%) vs Automatic Coverage (%) across risk thresholds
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
