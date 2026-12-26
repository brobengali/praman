"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  FileText,
  GitBranch,
  Play,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { BenchmarkView } from "@/components/BenchmarkView";
import { ConstraintGraphView } from "@/components/ConstraintGraphView";
import { DocumentCanvas } from "@/components/DocumentCanvas";
import type {
  BenchmarkResponse,
  DocumentSummary,
  PipelineMode,
  VerificationResult,
} from "@/lib/types";

type Tab = "inspector" | "graph" | "benchmark";

const STATUS_BADGE: Record<string, string> = {
  ACCEPTED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  CORRECTED: "border-amber-200 bg-amber-50 text-amber-800",
  ABSTAINED: "border-red-200 bg-red-50 text-red-800",
  SOURCE_DISCREPANCY: "border-red-200 bg-red-50 text-red-800",
};

const DECISION_BADGE: Record<string, string> = {
  ACCEPT: "border-emerald-300 bg-emerald-50 text-emerald-900",
  RETRY: "border-amber-300 bg-amber-50 text-amber-900",
  ABSTAIN: "border-red-300 bg-red-50 text-red-900",
};

export default function PramaanWorkspace() {
  const [tab, setTab] = useState<Tab>("inspector");
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>("INV-2026-0042");
  const [mode, setMode] = useState<PipelineMode>("B4");
  const [acceptMaxRisk, setAcceptMaxRisk] = useState(0.25);
  const [abstainMinRisk, setAbstainMinRisk] = useState(0.6);

  const [result, setResult] = useState<VerificationResult | null>(null);
  const [selectedField, setSelectedField] = useState<string | null>("invoice_total");
  const [ledgerView, setLedgerView] = useState<"ledger" | "json" | "trace">("ledger");
  const [verifying, setVerifying] = useState(false);

  const [benchmark, setBenchmark] = useState<BenchmarkResponse | null>(null);
  const [benchLoading, setBenchLoading] = useState(false);
  const [benchSplit, setBenchSplit] = useState("");

  const verifyDoc = useCallback(
    async (
      docId: string,
      runMode: PipelineMode,
      maxRisk = acceptMaxRisk,
      minRisk = abstainMinRisk
    ) => {
      setVerifying(true);
      try {
        const res = await fetch(`/api/documents/${docId}/verify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: runMode,
            accept_max_risk: maxRisk,
            abstain_min_risk: minRisk,
          }),
        });
        if (res.ok) {
          const data: VerificationResult = await res.json();
          setResult(data);
          const interesting =
            data.fields.find((f) => f.status !== "ACCEPTED") ??
            data.fields.find((f) => f.field === "invoice_total") ??
            data.fields[0];
          if (interesting) setSelectedField(interesting.field);
        }
      } finally {
        setVerifying(false);
      }
    },
    [acceptMaxRisk, abstainMinRisk]
  );

  useEffect(() => {
    fetch("/api/documents?limit=40")
      .then((r) => r.json())
      .then((d) => {
        setDocs(d.documents ?? []);
        if (d.documents?.length) {
          const first = d.documents[0].doc_id;
          setSelectedDocId(first);
          verifyDoc(first, "B4");
        }
      })
      .catch(() => {});
  }, []);

  const loadBenchmark = useCallback(async (splitVal: string, refresh = false) => {
    setBenchLoading(true);
    try {
      const params = new URLSearchParams();
      if (splitVal) params.set("split", splitVal);
      if (refresh) params.set("refresh", "true");
      const res = await fetch(`/api/benchmark?${params.toString()}`);
      if (res.ok) {
        setBenchmark(await res.json());
      }
    } finally {
      setBenchLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "benchmark" && !benchmark) {
      loadBenchmark(benchSplit);
    }
  }, [tab, benchmark, benchSplit, loadBenchmark]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F7F7F5]">
      {/* Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-zinc-900 font-mono text-xs font-bold text-white">
              P
            </div>
            <span className="text-sm font-semibold tracking-tight text-zinc-900">
              Pramaan
            </span>
          </div>
          <span className="text-xs text-zinc-400">|</span>
          <span className="text-xs text-zinc-500">
            Every extracted value must earn its trust.
          </span>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 p-0.5">
          <button
            type="button"
            onClick={() => setTab("inspector")}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1 text-xs font-medium transition-colors ${
              tab === "inspector"
                ? "bg-white text-zinc-900 shadow-sm"
                : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Document Inspector
          </button>
          <button
            type="button"
            onClick={() => setTab("graph")}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1 text-xs font-medium transition-colors ${
              tab === "graph"
                ? "bg-white text-zinc-900 shadow-sm"
                : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            <GitBranch className="h-3.5 w-3.5" />
            Constraint Graph
          </button>
          <button
            type="button"
            onClick={() => setTab("benchmark")}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1 text-xs font-medium transition-colors ${
              tab === "benchmark"
                ? "bg-white text-zinc-900 shadow-sm"
                : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Pramaan-Bench &amp; Ablations
          </button>
        </nav>

        {/* Pipeline Mode Selector */}
        <div className="flex items-center gap-2">
          <select
            value={mode}
            onChange={(e) => {
              const nextMode = e.target.value as PipelineMode;
              setMode(nextMode);
              verifyDoc(selectedDocId, nextMode);
            }}
            className="rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 focus:outline-none"
          >
            <option value="B0">B0 · Vanilla Patram</option>
            <option value="B1">B1 · Improved Prompt</option>
            <option value="B2">B2 · Majority Voting</option>
            <option value="B3">B3 · Deterministic Graph</option>
            <option value="B4">B4 · Full Pramaan</option>
          </select>
          <button
            type="button"
            onClick={() => verifyDoc(selectedDocId, mode)}
            disabled={verifying}
            className="inline-flex items-center gap-1.5 rounded bg-zinc-900 px-3 py-1 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            <Play className="h-3 w-3" />
            {verifying ? "Verifying..." : "Verify"}
          </button>
        </div>
      </header>

      {/* Main Content */}
      {tab === "inspector" && (
        <div className="flex flex-1 overflow-hidden">
          {/* Left Queue */}
          <aside className="flex w-64 shrink-0 flex-col border-r border-zinc-200 bg-white">
            <div className="border-b border-zinc-100 px-3 py-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Document Queue ({docs.length})
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
              {docs.map((d) => {
                const active = d.doc_id === selectedDocId;
                return (
                  <button
                    key={d.doc_id}
                    type="button"
                    onClick={() => {
                      setSelectedDocId(d.doc_id);
                      verifyDoc(d.doc_id, mode);
                    }}
                    className={`w-full px-3 py-2.5 text-left transition-colors ${
                      active ? "bg-zinc-100" : "hover:bg-zinc-50"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-zinc-900">
                        {d.doc_id}
                      </span>
                      <span className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-zinc-600">
                        {d.corruption}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-xs text-zinc-500">
                      {d.vendor_name}
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Center Canvas */}
          <main className="flex-1 overflow-hidden">
            <DocumentCanvas
              result={result}
              selectedField={selectedField}
              onSelectField={setSelectedField}
            />
          </main>

          {/* Right Evidence Inspector */}
          <aside className="flex w-[420px] shrink-0 flex-col border-l border-zinc-200 bg-white">
            {result && (
              <>
                <div className="border-b border-zinc-200 p-4">
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs font-semibold ${
                        DECISION_BADGE[result.decision] ?? ""
                      }`}
                    >
                      {result.decision === "ACCEPT" ? (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      )}
                      DECISION: {result.decision}
                    </span>
                    <div className="font-mono text-xs tabular-nums text-zinc-500">
                      Risk {result.overall_risk.toFixed(2)} · {result.latency_ms.toFixed(1)} ms
                    </div>
                  </div>

                  <div className="mt-3 flex gap-1 border-b border-zinc-100 pb-1">
                    {(["ledger", "trace", "json"] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setLedgerView(v)}
                        className={`rounded px-2.5 py-1 text-xs font-medium capitalize ${
                          ledgerView === v
                            ? "bg-zinc-900 text-white"
                            : "text-zinc-600 hover:bg-zinc-100"
                        }`}
                      >
                        {v === "json" ? "Evidence JSON" : v === "trace" ? "Audit Trace" : "Field Ledger"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4">
                  {ledgerView === "ledger" && (
                    <div className="space-y-2.5">
                      {result.fields.map((f) => {
                        const isSel = f.field === selectedField;
                        const changed = f.display_initial !== f.display_verified;
                        return (
                          <div
                            key={f.field}
                            onClick={() => setSelectedField(f.field)}
                            className={`cursor-pointer rounded border p-3 transition-colors ${
                              isSel
                                ? "border-zinc-900 bg-zinc-50"
                                : "border-zinc-200 bg-white hover:border-zinc-300"
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="text-xs font-medium text-zinc-900">{f.label}</div>
                                <div className="font-mono text-[11px] text-zinc-400">{f.field}</div>
                              </div>
                              <span
                                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                  STATUS_BADGE[f.status] ?? ""
                                }`}
                              >
                                {f.status}
                              </span>
                            </div>

                            <div className="mt-2 flex items-baseline justify-between">
                              <div className="font-mono text-sm tabular-nums">
                                {changed && (
                                  <span className="mr-2 text-zinc-400 line-through">
                                    {f.display_initial}
                                  </span>
                                )}
                                <span className="font-semibold text-zinc-900">
                                  {f.display_verified}
                                </span>
                              </div>
                              <div className="font-mono text-[11px] tabular-nums text-zinc-500">
                                risk {f.risk_score.toFixed(2)}
                              </div>
                            </div>

                            <div className="mt-2 flex items-center gap-3 text-[11px] text-zinc-600">
                              <span className="inline-flex items-center gap-1">
                                {f.checks.arithmetic ? (
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <AlertCircle className="h-3 w-3 text-red-600" />
                                )}
                                Arithmetic
                              </span>
                              <span className="inline-flex items-center gap-1">
                                {f.checks.visual_consistency ? (
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <AlertCircle className="h-3 w-3 text-red-600" />
                                )}
                                Visual
                              </span>
                              {f.evidence && (
                                <span className="ml-auto font-mono text-[10px] text-zinc-400">
                                  [{f.evidence.bbox.join(", ")}]
                                </span>
                              )}
                            </div>

                            {f.notes.length > 0 && (
                              <div className="mt-2 rounded bg-zinc-100 px-2 py-1.5 text-[11px] leading-snug text-zinc-700">
                                {f.notes[0]}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {ledgerView === "trace" && (
                    <div className="space-y-2">
                      {result.trace.map((line, i) => (
                        <div
                          key={i}
                          className="rounded border border-zinc-200 bg-zinc-50 p-2.5 font-mono text-xs leading-relaxed text-zinc-800"
                        >
                          {line}
                        </div>
                      ))}
                    </div>
                  )}

                  {ledgerView === "json" && (
                    <pre className="overflow-x-auto rounded border border-zinc-200 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-100">
                      {JSON.stringify(
                        result.fields.find((f) => f.field === selectedField) ?? result.fields,
                        null,
                        2
                      )}
                    </pre>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {tab === "graph" && (
        <div className="flex-1 overflow-y-auto">
          <ConstraintGraphView
            result={result}
            acceptMaxRisk={acceptMaxRisk}
            abstainMinRisk={abstainMinRisk}
            onThresholdsChange={(a, b) => {
              setAcceptMaxRisk(a);
              setAbstainMinRisk(b);
              verifyDoc(selectedDocId, mode, a, b);
            }}
          />
        </div>
      )}

      {tab === "benchmark" && (
        <div className="flex-1 overflow-y-auto">
          <BenchmarkView
            data={benchmark}
            loading={benchLoading}
            split={benchSplit}
            onSplitChange={(s) => {
              setBenchSplit(s);
              loadBenchmark(s, true);
            }}
            onRefresh={() => loadBenchmark(benchSplit, true)}
          />
        </div>
      )}
    </div>
  );
}
