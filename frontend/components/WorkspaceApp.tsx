"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  GitBranch,
  GitCompare,
  MinusCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Printer,
  RefreshCw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { BenchmarkView } from "@/components/BenchmarkView";
import { CompareResultsModal } from "@/components/CompareResultsModal";
import { ConstraintGraphView } from "@/components/ConstraintGraphView";
import { DocumentCanvas } from "@/components/DocumentCanvas";
import { EvidenceModal } from "@/components/EvidenceModal";
import { GuidedWalkthrough } from "@/components/GuidedWalkthrough";
import { PrintableReport } from "@/components/PrintableReport";
import { UPLOAD_SESSION_KEY, UploadDocumentView, type UploadedDocMeta } from "@/components/UploadDocumentView";
import { VerificationSummaryCard } from "@/components/VerificationSummaryCard";
import {
  CORRUPTION_LABELS,
  EXECUTION_MODE_META,
  MODE_LABELS,
  STATUS_LABELS,
} from "@/lib/labels";
import { selectPrimaryIssue, sortFieldsByPriority } from "@/lib/issueSelection";
import type {
  BenchmarkResponse,
  DocumentSummary,
  DocumentsListResponse,
  EvidenceBackedField,
  ExecutionMode,
  FieldStatus,
  PipelineMode,
  VerificationResult,
} from "@/lib/types";

type Tab = "upload" | "samples" | "how_it_works" | "performance";

const STATUS_BADGE: Record<FieldStatus, string> = {
  ACCEPTED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  CORRECTED: "border-amber-200 bg-amber-50 text-amber-900",
  ABSTAINED: "border-red-200 bg-red-50 text-red-800",
  SOURCE_DISCREPANCY: "border-red-200 bg-red-50 text-red-800",
  UNVERIFIED: "border-zinc-300 bg-zinc-100 text-zinc-700",
};

const DECISION_BADGE: Record<string, string> = {
  ACCEPT: "border-emerald-300 bg-emerald-50 text-emerald-900",
  RETRY: "border-amber-300 bg-amber-50 text-amber-900",
  ABSTAIN: "border-red-300 bg-red-50 text-red-900",
};

const STATUS_ORDER: Record<FieldStatus, number> = {
  SOURCE_DISCREPANCY: 0,
  ABSTAINED: 1,
  CORRECTED: 2,
  UNVERIFIED: 3,
  ACCEPTED: 4,
};

export interface WorkspaceAppProps {
  initialDocId?: string;
  initialTab?: Tab;
  initialUploadId?: string;
}

export default function PramaanWorkspace({
  initialDocId,
  initialTab,
  initialUploadId,
}: WorkspaceAppProps = {}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(initialTab ?? "samples");
  const [patramConfigured, setPatramConfigured] = useState(false);
  const [maxUploadMb, setMaxUploadMb] = useState(10);
  const [activeUpload, setActiveUpload] = useState<UploadedDocMeta | null>(null);
  const [showIntro, setShowIntro] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [executionMode, setExecutionMode] = useState<ExecutionMode>("synthetic");

  const [selectedDocId, setSelectedDocId] = useState<string>("INV-2026-0042");
  const [mode, setMode] = useState<PipelineMode>("B4");
  const [acceptMaxRisk, setAcceptMaxRisk] = useState(0.25);
  const [abstainMinRisk, setAbstainMinRisk] = useState(0.6);

  const [result, setResult] = useState<VerificationResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [selectedField, setSelectedField] = useState<string | null>("invoice_total");
  const [ledgerView, setLedgerView] = useState<"results" | "history" | "raw">("results");
  const [showAcceptedFields, setShowAcceptedFields] = useState(false);
  const [modalField, setModalField] = useState<EvidenceBackedField | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [showWalkthrough, setShowWalkthrough] = useState(true);

  const [benchmark, setBenchmark] = useState<BenchmarkResponse | null>(null);
  const [benchLoading, setBenchLoading] = useState(false);
  const [benchError, setBenchError] = useState<string | null>(null);
  const [benchSplit, setBenchSplit] = useState("");

  const syncUrlParams = useCallback(
    (updates: Record<string, string | null>) => {
      if (typeof window === "undefined") return;
      const params = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(updates)) {
        if (v === null) params.delete(k);
        else params.set(k, v);
      }
      const qs = params.toString();
      router.replace(qs ? `/workspace?${qs}` : "/workspace", { scroll: false });
    },
    [router]
  );

  // Sync with browser Back/Forward query parameter changes
  useEffect(() => {
    if (initialTab && initialTab !== tab) {
      setTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (initialDocId && initialDocId !== selectedDocId && docs.some((d) => d.doc_id === initialDocId)) {
      setSelectedDocId(initialDocId);
      verifyDoc(initialDocId, mode);
    }
  }, [initialDocId]);

  // Race-condition protection for rapid document switching
  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);

  const verifyDoc = useCallback(
    async (
      docId: string,
      runMode: PipelineMode,
      maxRisk = acceptMaxRisk,
      minRisk = abstainMinRisk
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const myReqId = ++reqIdRef.current;

      setVerifying(true);
      setVerifyError(null);
      try {
        const res = await fetch(`/api/documents/${docId}/verify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            mode: runMode,
            accept_max_risk: maxRisk,
            abstain_min_risk: minRisk,
          }),
        });
        if (!res.ok) {
          throw new Error(`Verification request failed (${res.status})`);
        }
        const data: VerificationResult = await res.json();
        if (myReqId !== reqIdRef.current) return;

        setResult(data);
        if (data.execution_mode) setExecutionMode(data.execution_mode);
        setShowAcceptedFields(false);

        const topIssue = selectPrimaryIssue(data);
        if (topIssue) setSelectedField(topIssue.field);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (myReqId !== reqIdRef.current) return;
        setVerifyError(err instanceof Error ? err.message : "Failed to verify document");
      } finally {
        if (myReqId === reqIdRef.current) {
          setVerifying(false);
        }
      }
    },
    [acceptMaxRisk, abstainMinRisk]
  );

  const loadDocuments = useCallback(async () => {
    setDocsLoading(true);
    setDocsError(null);
    try {
      const res = await fetch("/api/documents?limit=100");
      if (!res.ok) throw new Error(`Failed to load documents (${res.status})`);
      const d: DocumentsListResponse = await res.json();
      const list = d.documents ?? [];
      setDocs(list);
      if (d.execution_mode) setExecutionMode(d.execution_mode);
      if (list.length > 0 && !initialUploadId) {
        const target =
          (initialDocId ? list.find((x) => x.doc_id === initialDocId) : undefined) ??
          list.find((x) => x.doc_id === "INV-2026-0042") ??
          list[0];
        setSelectedDocId(target.doc_id);
        verifyDoc(target.doc_id, "B4");
      }
    } catch (err) {
      setDocsError(err instanceof Error ? err.message : "Failed to fetch document queue");
    } finally {
      setDocsLoading(false);
    }
  }, [initialDocId, verifyDoc]);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => {
        if (typeof h?.max_upload_mb === "number") {
          setMaxUploadMb(h.max_upload_mb);
        }
        if (h?.patram_remote_configured) {
          setPatramConfigured(true);
          if (!initialDocId && !initialTab && !initialUploadId) {
            setTab("upload");
          }
        }
      })
      .catch(() => {});

    if (initialUploadId) {
      try {
        const saved = sessionStorage.getItem(UPLOAD_SESSION_KEY);
        if (saved) setActiveUpload(JSON.parse(saved) as UploadedDocMeta);
      } catch {
        // ignore
      }
      fetch(`/api/uploads/${encodeURIComponent(initialUploadId)}/result`)
        .then((r) => (r.ok ? r.json() : null))
        .then((res: VerificationResult | null) => {
          if (res) {
            setResult(res);
            setSelectedDocId(res.doc_id);
            if (res.execution_mode) setExecutionMode(res.execution_mode);
            const firstIssue = selectPrimaryIssue(res);
            if (firstIssue) setSelectedField(firstIssue.field);
          }
        })
        .catch(() => {});
    }

    loadDocuments();
    return () => abortRef.current?.abort();
  }, [initialDocId, initialTab, initialUploadId, loadDocuments]);

  const loadBenchmark = useCallback(async (splitVal: string, refresh = false) => {
    setBenchLoading(true);
    setBenchError(null);
    try {
      const params = new URLSearchParams();
      if (splitVal) params.set("split", splitVal);
      if (refresh) params.set("refresh", "true");
      const res = await fetch(`/api/benchmark?${params.toString()}`);
      if (!res.ok) throw new Error(`Benchmark request failed (${res.status})`);
      const data: BenchmarkResponse = await res.json();
      setBenchmark(data);
      if (data.execution_mode) setExecutionMode(data.execution_mode);
    } catch (err) {
      setBenchError(err instanceof Error ? err.message : "Failed to load benchmark");
    } finally {
      setBenchLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "performance" && !benchmark && !benchLoading) {
      loadBenchmark(benchSplit);
    }
  }, [tab, benchmark, benchLoading, benchSplit, loadBenchmark]);

  // Dynamically verified guided examples (with fallback discovery if IDs change)
  const guidedExamples = useMemo(() => {
    if (docs.length === 0) return [];
    const ex1 =
      docs.find((d) => d.doc_id === "INV-2026-0042") ??
      docs.find((d) => d.corruption === "digit_shift_10x" || d.corruption === "missing_decimal");
    const ex2 =
      docs.find((d) => d.doc_id === "INV-2026-0008") ??
      docs.find((d) => d.is_source_error || d.corruption === "source_math_error");
    const ex3 =
      docs.find((d) => d.doc_id === "PO-2026-0009") ??
      docs.find((d) => d.corruption === "missing_info");

    const items: Array<{ title: string; subtitle: string; doc: DocumentSummary }> = [];
    if (ex1) items.push({ title: "Incorrect extraction", subtitle: "10× digit shift caught & fixed", doc: ex1 });
    if (ex2) items.push({ title: "Printed calculation error", subtitle: "Vendor math typo flagged", doc: ex2 });
    if (ex3) items.push({ title: "Missing information", subtitle: "Unreadable field abstained", doc: ex3 });
    return items;
  }, [docs]);

  const guidedIds = useMemo(
    () => new Set(guidedExamples.map((g) => g.doc.doc_id)),
    [guidedExamples]
  );
  const otherDocs = useMemo(
    () => docs.filter((d) => !guidedIds.has(d.doc_id)),
    [docs, guidedIds]
  );

  // Sort fields by importance using shared issueSelection logic
  const { priorityFields, acceptedFields } = useMemo(() => {
    if (!result) return { priorityFields: [], acceptedFields: [] };
    const sorted = sortFieldsByPriority(result.fields);
    return {
      priorityFields: sorted.filter((f) => f.status !== "ACCEPTED"),
      acceptedFields: sorted.filter((f) => f.status === "ACCEPTED"),
    };
  }, [result]);

  const execMeta = EXECUTION_MODE_META[executionMode];
  const hasResultsForSelected = result?.doc_id === selectedDocId;

  return (
    <>
    <div className="no-print flex min-h-screen flex-col overflow-x-hidden bg-[#F7F7F5] lg:h-screen lg:overflow-hidden">
      {/* Top Bar */}
      <header className="relative z-30 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-2">
        <div className="flex items-center gap-2.5">
          <Link href="/" className="flex items-center gap-2 hover:opacity-80">
            <div className="flex h-7 w-7 items-center justify-center rounded bg-zinc-900 font-mono text-xs font-bold text-white">
              P
            </div>
            <span className="text-sm font-semibold tracking-tight text-zinc-900">
              Pramaan
            </span>
          </Link>
          <span
            title={execMeta.description}
            className={`rounded border px-2 py-0.5 text-[11px] font-medium ${execMeta.badgeClass}`}
          >
            {execMeta.label}
          </span>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex flex-wrap items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 p-0.5">
          <button
            type="button"
            onClick={() => {
              setTab("upload");
              syncUrlParams({ tab: "upload" });
            }}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === "upload"
                ? "bg-white text-zinc-900 shadow-sm"
                : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Document
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("samples");
              syncUrlParams({ tab: "samples" });
            }}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === "samples"
                ? "bg-white text-zinc-900 shadow-sm"
                : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Explore Samples
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("how_it_works");
              syncUrlParams({ tab: "how_it_works" });
            }}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === "how_it_works"
                ? "bg-white text-zinc-900 shadow-sm"
                : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            <GitBranch className="h-3.5 w-3.5" />
            How It Works
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("performance");
              syncUrlParams({ tab: "performance" });
            }}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === "performance"
                ? "bg-white text-zinc-900 shadow-sm"
                : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Performance
          </button>
        </nav>

        {/* Primary Action + Advanced Settings */}
        <div className="relative flex items-center gap-2">
          {result && (
            <>
              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                className="hidden items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 md:inline-flex"
              >
                <GitCompare className="h-3.5 w-3.5" />
                Compare Results
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="hidden items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 md:inline-flex"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Report
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowAdvanced((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Advanced Settings</span>
          </button>

          <button
            type="button"
            onClick={() => verifyDoc(selectedDocId, mode)}
            disabled={verifying || !selectedDocId}
            className="inline-flex items-center gap-1.5 rounded bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {hasResultsForSelected ? (
              <RefreshCw className={`h-3.5 w-3.5 ${verifying ? "animate-spin" : ""}`} />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            {verifying
              ? "Verifying..."
              : hasResultsForSelected
                ? "Re-verify"
                : "Verify"}
          </button>

          {showAdvanced && (
            <div className="absolute right-0 top-11 z-40 w-80 rounded-md border border-zinc-200 bg-white p-4 shadow-lg">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-900">
                  Advanced Settings
                </span>
                <button
                  type="button"
                  onClick={() => setShowAdvanced(false)}
                  aria-label="Close advanced settings"
                  className="text-zinc-400 hover:text-zinc-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <label className="block text-xs font-medium text-zinc-700">
                Verification Pipeline Mode
              </label>
              <select
                value={mode}
                onChange={(e) => {
                  const nextMode = e.target.value as PipelineMode;
                  setMode(nextMode);
                  verifyDoc(selectedDocId, nextMode);
                }}
                className="mt-1.5 w-full rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-800 focus:outline-none"
              >
                {(Object.keys(MODE_LABELS) as PipelineMode[]).map((m) => (
                  <option key={m} value={m}>
                    {MODE_LABELS[m]}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs leading-relaxed text-zinc-500">
                Use <span className="font-mono">B4</span> for full verification with targeted
                re-extraction, or compare against baseline modes <span className="font-mono">B0–B3</span>.
              </p>
            </div>
          )}
        </div>
      </header>

      {/* Compact Dismissible Introduction */}
      {showIntro && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-50 px-4 py-2.5">
          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-4">
            <div className="text-xs font-semibold text-zinc-900">
              AI can read an invoice incorrectly. Pramaan catches it.
            </div>
            <div className="text-xs text-zinc-600">
              Pramaan checks extracted values against the original document, validates calculations
              and flags anything it cannot confidently verify.
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800">
              Extract → Verify → Resolve
            </span>
            <button
              type="button"
              onClick={() => setShowIntro(false)}
              aria-label="Dismiss introduction"
              className="rounded p-1 text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {tab === "upload" && (
        <div className="flex-1 overflow-y-auto">
          <UploadDocumentView
            patramConfigured={patramConfigured}
            maxUploadMb={maxUploadMb}
            onSwitchToSamples={() => setTab("samples")}
            onVerificationComplete={(res, meta) => {
              setActiveUpload(meta);
              setResult(res);
              setSelectedDocId(res.doc_id);
              if (res.execution_mode) setExecutionMode(res.execution_mode);
              const firstIssue = selectPrimaryIssue(res);
              if (firstIssue) setSelectedField(firstIssue.field);
              setTab("samples");
              syncUrlParams({ tab: "samples", doc: null });
            }}
          />
        </div>
      )}

      {tab === "samples" && (
        <div className="flex flex-1 flex-col lg:flex-row lg:overflow-hidden">
          {/* Left Document Sidebar (Collapsible; ordered below summary on mobile) */}
          {sidebarOpen ? (
            <aside className="order-3 flex w-full shrink-0 flex-col border-b border-zinc-200 bg-white lg:order-1 lg:w-72 lg:border-b-0 lg:border-r">
              <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2.5">
                <span className="text-xs font-semibold text-zinc-800">
                  Documents ({docs.length})
                </span>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Collapse document sidebar"
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              </div>

              {docsError && (
                <div className="m-3 rounded border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                  <div>{docsError}</div>
                  <button
                    type="button"
                    onClick={loadDocuments}
                    className="mt-2 rounded border border-red-300 bg-white px-2 py-1 font-medium text-red-900"
                  >
                    Retry
                  </button>
                </div>
              )}

              {docsLoading ? (
                <div className="space-y-2 p-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-14 animate-pulse rounded bg-zinc-100" />
                  ))}
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto lg:max-h-none lg:flex-1">
                  {/* Guided Examples */}
                  {activeUpload && result?.doc_id === activeUpload.upload_id && (
                    <div className="border-b border-zinc-200 bg-emerald-50/60 p-2.5">
                      <div className="mb-1.5 flex items-center justify-between px-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                          Your Uploaded Document
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const prev = activeUpload;
                            setActiveUpload(null);
                            await fetch(
                              `/api/uploads/${prev.upload_id}`,
                              { method: "DELETE" }
                            ).catch(() => {});
                            try {
                              sessionStorage.removeItem(UPLOAD_SESSION_KEY);
                            } catch {
                              // ignore
                            }
                            const fallback =
                              docs.find((x) => x.doc_id === "INV-2026-0042") ?? docs[0];
                            if (fallback) {
                              setSelectedDocId(fallback.doc_id);
                              verifyDoc(fallback.doc_id, mode);
                            }
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700 hover:underline"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      </div>
                      <div className="rounded border border-emerald-300 bg-white px-2.5 py-2 text-xs font-medium text-zinc-900">
                        {activeUpload.filename}
                      </div>
                    </div>
                  )}

                  {guidedExamples.length > 0 && (
                    <div className="border-b border-zinc-200 bg-zinc-50/70 p-2.5">
                      <div className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                        Guided Examples
                      </div>
                      <div className="space-y-1.5">
                        {guidedExamples.map(({ title, subtitle, doc }) => {
                          const active = doc.doc_id === selectedDocId;
                          return (
                            <button
                              key={doc.doc_id}
                              type="button"
                              onClick={() => {
                                setSelectedDocId(doc.doc_id);
                                syncUrlParams({ doc: doc.doc_id, tab: "samples" });
                                verifyDoc(doc.doc_id, mode);
                              }}
                              className={`w-full rounded border px-2.5 py-2 text-left transition-colors ${
                                active
                                  ? "border-zinc-900 bg-white shadow-sm"
                                  : "border-zinc-200 bg-white hover:border-zinc-300"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-zinc-900">
                                  {title}
                                </span>
                                <span className="font-mono text-[11px] text-zinc-500">
                                  {doc.doc_id}
                                </span>
                              </div>
                              <div className="mt-0.5 text-xs text-zinc-600">{subtitle}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Browse all documents */}
                  <div className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Browse all documents ({otherDocs.length})
                  </div>
                  <div className="divide-y divide-zinc-100">
                    {otherDocs.map((d) => {
                      const active = d.doc_id === selectedDocId;
                      return (
                        <button
                          key={d.doc_id}
                          type="button"
                          onClick={() => {
                            setSelectedDocId(d.doc_id);
                            syncUrlParams({ doc: d.doc_id, tab: "samples" });
                            verifyDoc(d.doc_id, mode);
                          }}
                          className={`w-full px-3 py-2.5 text-left transition-colors ${
                            active ? "bg-zinc-100" : "hover:bg-zinc-50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold text-zinc-900">
                              {d.doc_id}
                            </span>
                            <span className="truncate rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[11px] text-zinc-600">
                              {CORRUPTION_LABELS[d.corruption] ?? d.corruption}
                            </span>
                          </div>
                          <div className="mt-1 truncate text-xs text-zinc-600">
                            {d.vendor_name}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </aside>
          ) : (
            <div className="flex shrink-0 items-start border-b border-zinc-200 bg-white p-2 lg:border-b-0 lg:border-r">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Expand document sidebar"
                className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <PanelLeftOpen className="h-4 w-4" />
                <span className="lg:hidden">Documents</span>
              </button>
            </div>
          )}

          {/* Center Document Viewer */}
          <main className="order-2 min-h-[480px] flex-1 lg:min-h-0 lg:overflow-hidden">
            <DocumentCanvas
              result={result}
              loading={verifying}
              selectedField={selectedField}
              onSelectField={setSelectedField}
              onOpenEvidenceModal={(f) => setModalField(f)}
            />
          </main>

          {/* Right Verification Results Panel (First on mobile) */}
          <aside className="order-1 flex w-full shrink-0 flex-col border-t border-zinc-200 bg-white lg:order-3 lg:w-[440px] lg:border-l lg:border-t-0">
            {verifyError && (
              <div className="m-4 flex items-center justify-between gap-2 rounded border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <span>{verifyError}</span>
                <button
                  type="button"
                  onClick={() => verifyDoc(selectedDocId, mode)}
                  className="rounded border border-red-300 bg-white px-2.5 py-1 font-medium text-red-900"
                >
                  Retry
                </button>
              </div>
            )}

            {verifying && !result && (
              <div className="space-y-3 p-4">
                <div className="h-28 animate-pulse rounded bg-zinc-100" />
                <div className="h-20 animate-pulse rounded bg-zinc-100" />
                <div className="h-20 animate-pulse rounded bg-zinc-100" />
              </div>
            )}

            {result && (
              <>
                <div className="border-b border-zinc-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-semibold ${
                        DECISION_BADGE[result.decision] ?? ""
                      }`}
                    >
                      {result.decision === "ACCEPT" ? (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      )}
                      {result.decision === "ACCEPT"
                        ? "Ready to Accept"
                        : "Human Review Required"}
                    </span>
                    <div className="font-mono text-xs tabular-nums text-zinc-500">
                      Risk {result.overall_risk.toFixed(2)} · {result.latency_ms.toFixed(1)} ms
                    </div>
                  </div>

                  <div className="mt-3 flex gap-1 border-b border-zinc-100 pb-1">
                    {(
                      [
                        ["results", "Verification Results"],
                        ["history", "Verification History"],
                        ["raw", "Raw Evidence"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setLedgerView(key)}
                        className={`rounded px-2.5 py-1 text-xs font-medium ${
                          ledgerView === key
                            ? "bg-zinc-900 text-white"
                            : "text-zinc-600 hover:bg-zinc-100"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto p-4">
                  {ledgerView === "results" && (
                    <>
                      <VerificationSummaryCard
                        result={result}
                        onViewEvidence={(f) => setModalField(f)}
                        onSelectField={setSelectedField}
                        onCompareResults={() => setCompareOpen(true)}
                        onViewPerformance={() => setTab("performance")}
                        onExploreNext={
                          guidedExamples.length > 1
                            ? () => {
                                const curIdx = guidedExamples.findIndex(
                                  (g) => g.doc.doc_id === selectedDocId
                                );
                                const next =
                                  guidedExamples[(curIdx + 1) % guidedExamples.length];
                                if (next) {
                                  setSelectedDocId(next.doc.doc_id);
                                  verifyDoc(next.doc.doc_id, mode);
                                }
                              }
                            : undefined
                        }
                      />

                      {showWalkthrough && (
                        <GuidedWalkthrough
                          result={result}
                          onDismiss={() => setShowWalkthrough(false)}
                        />
                      )}

                      {/* Priority fields (Source discrepancies, Abstained, Corrected) */}
                      {priorityFields.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="text-xs font-semibold text-zinc-700">
                            Flagged &amp; Corrected Fields ({priorityFields.length})
                          </div>
                          {priorityFields.map((f) => {
                            const isSel = f.field === selectedField;
                            const changed = f.display_initial !== f.display_verified;
                            return (
                              <div
                                key={f.field}
                                onClick={() => setSelectedField(f.field)}
                                className={`cursor-pointer rounded-md border p-3 transition-colors ${
                                  isSel
                                    ? "border-zinc-900 bg-zinc-50"
                                    : "border-zinc-200 bg-white hover:border-zinc-300"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-sm font-medium text-zinc-900">
                                    {f.label}
                                  </span>
                                  <span
                                    className={`rounded border px-2 py-0.5 text-xs font-medium ${
                                      STATUS_BADGE[f.status]
                                    }`}
                                  >
                                    {STATUS_LABELS[f.status]}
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
                                  <span className="font-mono text-xs tabular-nums text-zinc-500">
                                    risk {f.risk_score.toFixed(2)}
                                  </span>
                                </div>

                                <div className="mt-2 flex items-center gap-3 text-xs text-zinc-600">
                                  <span className="inline-flex items-center gap-1">
                                    {f.checks.arithmetic === null ? (
                                      <MinusCircle className="h-3.5 w-3.5 text-zinc-400" />
                                    ) : f.checks.arithmetic ? (
                                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                    ) : (
                                      <AlertCircle className="h-3.5 w-3.5 text-red-600" />
                                    )}
                                    Arithmetic{f.checks.arithmetic === null ? " (Unchecked)" : ""}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    {f.checks.visual_consistency === null ? (
                                      <MinusCircle className="h-3.5 w-3.5 text-zinc-400" />
                                    ) : f.checks.visual_consistency ? (
                                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                    ) : (
                                      <AlertCircle className="h-3.5 w-3.5 text-red-600" />
                                    )}
                                    Visual Read{f.checks.visual_consistency === null ? " (Unchecked)" : ""}
                                  </span>
                                </div>

                                {f.notes.length > 0 && (
                                  <div className="mt-2 rounded bg-zinc-100 px-2.5 py-1.5 text-xs leading-relaxed text-zinc-700">
                                    {f.notes[0]}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Accepted fields collapsed by default */}
                      {acceptedFields.length > 0 && (
                        <div className="rounded-md border border-zinc-200 bg-zinc-50/50">
                          <button
                            type="button"
                            onClick={() => setShowAcceptedFields((v) => !v)}
                            className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100/70"
                          >
                            <span>Verified fields ({acceptedFields.length})</span>
                            {showAcceptedFields ? (
                              <ChevronDown className="h-4 w-4 text-zinc-500" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-zinc-500" />
                            )}
                          </button>
                          {showAcceptedFields && (
                            <div className="divide-y divide-zinc-200 border-t border-zinc-200 bg-white">
                              {acceptedFields.map((f) => {
                                const isSel = f.field === selectedField;
                                return (
                                  <button
                                    key={f.field}
                                    type="button"
                                    onClick={() => setSelectedField(f.field)}
                                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors ${
                                      isSel ? "bg-zinc-100" : "hover:bg-zinc-50"
                                    }`}
                                  >
                                    <span className="font-medium text-zinc-800">{f.label}</span>
                                    <span className="font-mono font-semibold tabular-nums text-zinc-900">
                                      {f.display_verified}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  {ledgerView === "history" && (
                    <div className="space-y-2">
                      {result.trace.map((line, i) => (
                        <div
                          key={i}
                          className="rounded border border-zinc-200 bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-800"
                        >
                          {line}
                        </div>
                      ))}
                    </div>
                  )}

                  {ledgerView === "raw" && (
                    <pre className="overflow-x-auto rounded border border-zinc-200 bg-zinc-950 p-3 font-mono text-xs leading-relaxed text-zinc-100">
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

      {tab === "how_it_works" && (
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

      {tab === "performance" && (
        <div className="flex-1 overflow-y-auto">
          <BenchmarkView
            data={benchmark}
            loading={benchLoading}
            error={benchError}
            split={benchSplit}
            onSplitChange={(s) => {
              setBenchSplit(s);
              loadBenchmark(s, true);
            }}
            onRefresh={() => loadBenchmark(benchSplit, true)}
          />
        </div>
      )}

      <EvidenceModal
        field={modalField}
        open={modalField !== null}
        onClose={() => setModalField(null)}
      />
      <CompareResultsModal
        result={result}
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
      />
    </div>
    <PrintableReport result={result} />
    </>
  );
}
