"use client";

import React from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Eye,
  GitCompare,
  HelpCircle,
  MinusCircle,
} from "lucide-react";
import { formatInr } from "@/lib/labels";
import { selectPrimaryIssue } from "@/lib/issueSelection";
import type { EvidenceBackedField, VerificationResult } from "@/lib/types";

interface Props {
  result: VerificationResult;
  onViewEvidence: (field: EvidenceBackedField) => void;
  onSelectField: (fieldName: string) => void;
  onCompareResults: () => void;
  onExploreNext?: () => void;
  onViewPerformance: () => void;
}

function getNumeric(result: VerificationResult, fieldName: string): number | null {
  const f = result.fields.find((x) => x.field === fieldName);
  return f && typeof f.verified_value === "number" ? f.verified_value : null;
}

export function VerificationSummaryCard({
  result,
  onViewEvidence,
  onSelectField,
  onCompareResults,
  onExploreNext,
  onViewPerformance,
}: Props) {
  const isBaselineUnverified =
    result.mode === "B0" ||
    result.mode === "B1" ||
    result.mode === "B2" ||
    result.fields.some((f) => f.status === "UNVERIFIED");

  const primaryIssue = selectPrimaryIssue(result);
  const sourceIssues = result.fields.filter((f) => f.status === "SOURCE_DISCREPANCY");
  const abstained = result.fields.filter((f) => f.status === "ABSTAINED");
  const corrected = result.fields.filter((f) => f.status === "CORRECTED");

  const subtotal = getNumeric(result, "subtotal");
  const gst = getNumeric(result, "gst_amount");
  const discount = getNumeric(result, "discount") ?? 0;
  const calculatedTotal =
    subtotal !== null && gst !== null ? subtotal + gst - discount : null;

  const calcFormula =
    subtotal !== null && gst !== null && calculatedTotal !== null
      ? `${formatInr(subtotal)} + ${formatInr(gst)}${discount > 0 ? ` − ${formatInr(discount)}` : ""} = ${formatInr(calculatedTotal)}`
      : null;

  const ActionBar = ({ evidenceField }: { evidenceField?: EvidenceBackedField }) => (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      {evidenceField && (
        <button
          type="button"
          onClick={() => {
            onSelectField(evidenceField.field);
            onViewEvidence(evidenceField);
          }}
          className="inline-flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-900 hover:bg-zinc-50"
        >
          <Eye className="h-3.5 w-3.5" />
          View Evidence
        </button>
      )}
      <button
        type="button"
        onClick={onCompareResults}
        className="inline-flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
      >
        <GitCompare className="h-3.5 w-3.5" />
        Compare Results
      </button>
      {onExploreNext && (
        <button
          type="button"
          onClick={onExploreNext}
          className="inline-flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
        >
          <ArrowRight className="h-3.5 w-3.5" />
          Explore Next Example
        </button>
      )}
      <button
        type="button"
        onClick={onViewPerformance}
        className="inline-flex items-center gap-1.5 rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
      >
        <BarChart3 className="h-3.5 w-3.5" />
        View Performance
      </button>
    </div>
  );

  // 0. Baseline Unverified Modes (B0/B1/B2) — never claim verified!
  if (isBaselineUnverified) {
    return (
      <div className="rounded-md border border-zinc-300 bg-zinc-50 p-4">
        <div className="flex items-start gap-2.5">
          <MinusCircle className="mt-0.5 h-4 w-4 shrink-0 text-zinc-600" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="text-sm font-semibold text-zinc-900">
              Unverified Baseline Extraction ({result.mode})
            </div>
            <p className="text-xs leading-relaxed text-zinc-700">
              <span className="font-semibold">What happened:</span> Baseline mode{" "}
              <span className="font-mono">{result.mode}</span> returned raw model outputs without
              running arithmetic, cross-field, or visual checks. Silent errors are accepted
              unchecked in this mode. Switch to <span className="font-mono">B4</span> in Advanced
              Settings to verify these values.
            </p>
            <ActionBar />
          </div>
        </div>
      </div>
    );
  }

  // 1. Source Discrepancy (printed calculation error)
  if (sourceIssues.length > 0) {
    const f = primaryIssue?.status === "SOURCE_DISCREPANCY" ? primaryIssue : sourceIssues[0];
    const printedVal = typeof f.verified_value === "number" ? f.verified_value : null;
    const diff =
      printedVal !== null && calculatedTotal !== null
        ? Math.abs(printedVal - calculatedTotal)
        : null;

    return (
      <div className="rounded-md border border-red-200 bg-red-50/70 p-4">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="text-sm font-semibold text-red-950">
              Printed calculation error on {f.label}
            </div>
            <div className="grid grid-cols-3 gap-2 rounded border border-red-200/80 bg-white p-2.5 text-xs">
              <div>
                <div className="text-zinc-500">Printed Amount</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-900">
                  {f.display_verified}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Calculated Amount</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-900">
                  {calculatedTotal !== null ? formatInr(calculatedTotal) : "—"}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Difference</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-red-700">
                  {diff !== null ? formatInr(diff) : "—"}
                </div>
              </div>
            </div>
            {calcFormula && (
              <div className="font-mono text-xs text-red-900">Expected: {calcFormula}</div>
            )}
            <p className="text-xs leading-relaxed text-red-900">
              <span className="font-semibold">Why &amp; what to do next:</span> Re-reading the
              cropped region confirmed the paper literally prints {f.display_verified}. Because the
              vendor&apos;s bill itself has wrong math, Pramaan flags this for human review rather
              than silently changing the figure.
            </p>
            <ActionBar evidenceField={f} />
          </div>
        </div>
      </div>
    );
  }

  // 2. Missing / Unreadable Information (Abstained)
  if (abstained.length > 0) {
    const f = primaryIssue?.status === "ABSTAINED" ? primaryIssue : abstained[0];
    return (
      <div className="rounded-md border border-red-200 bg-red-50/70 p-4">
        <div className="flex items-start gap-2.5">
          <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="text-sm font-semibold text-red-950">
              Cannot confidently verify {f.label}
            </div>
            <p className="text-xs leading-relaxed text-red-900">
              <span className="font-semibold">Why &amp; what to do next:</span>{" "}
              {f.notes[0] ??
                "The value is missing, occluded, or unreadable across cropped re-reads. Pramaan abstains instead of guessing—inspect the document region and enter or confirm the value manually."}
            </p>
            <ActionBar evidenceField={f} />
          </div>
        </div>
      </div>
    );
  }

  // 3. Corrected Value(s)
  if (corrected.length > 0) {
    const f = primaryIssue?.status === "CORRECTED" ? primaryIssue : corrected[0];
    const initNum = typeof f.initial_value === "number" ? f.initial_value : null;
    const verNum = typeof f.verified_value === "number" ? f.verified_value : null;
    const diff = initNum !== null && verNum !== null ? Math.abs(initNum - verNum) : null;

    return (
      <div className="rounded-md border border-amber-200 bg-amber-50/70 p-4">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="text-sm font-semibold text-amber-950">
              Caught and corrected extraction error on {f.label}
            </div>
            <div className="grid grid-cols-3 gap-2 rounded border border-amber-200/80 bg-white p-2.5 text-xs">
              <div>
                <div className="text-zinc-500">Original Read</div>
                <div className="mt-0.5 font-mono text-sm text-zinc-400 line-through">
                  {f.display_initial}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Verified Value</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-900">
                  {f.display_verified}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Difference</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-amber-800">
                  {diff !== null ? formatInr(diff) : "—"}
                </div>
              </div>
            </div>
            {calcFormula && (
              <div className="font-mono text-xs text-amber-950">Calculation: {calcFormula}</div>
            )}
            <p className="text-xs leading-relaxed text-amber-900">
              <span className="font-semibold">What happened:</span>{" "}
              {f.notes[0] ??
                "Initial extraction violated document arithmetic. Targeted region re-extraction recovered the printed value and restored mathematical consistency."}
            </p>
            <ActionBar evidenceField={f} />
          </div>
        </div>
      </div>
    );
  }

  // 4. Non-ACCEPT decision or violated constraints without specific field tag
  if (result.decision !== "ACCEPT" || result.constraint_graph.violated_constraints.length > 0) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50/70 p-4">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="text-sm font-semibold text-red-950">
              Document flagged for review ({result.decision})
            </div>
            <p className="text-xs text-red-900">
              One or more mathematical or visual checks did not pass. Inspect the flagged checks
              before accepting this document.
            </p>
            <ActionBar />
          </div>
        </div>
      </div>
    );
  }

  // 5. All Verified
  return (
    <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-4">
      <div className="flex items-start gap-2.5">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="text-sm font-semibold text-emerald-950">
            All extracted values verified
          </div>
          {calcFormula && (
            <div className="font-mono text-xs text-emerald-900">Verified math: {calcFormula}</div>
          )}
          <p className="text-xs text-emerald-900">
            Every arithmetic, cross-field, and visual check passed with no discrepancies.
          </p>
          <ActionBar />
        </div>
      </div>
    </div>
  );
}
