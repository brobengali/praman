"use client";

import React, { useState } from "react";
import { ChevronLeft, ChevronRight, RotateCcw, X } from "lucide-react";
import { formatInr } from "@/lib/labels";
import { selectPrimaryIssue } from "@/lib/issueSelection";
import type { VerificationResult } from "@/lib/types";

interface Props {
  result: VerificationResult;
  onDismiss: () => void;
}

export function GuidedWalkthrough({ result, onDismiss }: Props) {
  const [step, setStep] = useState(0);

  const targetField = selectPrimaryIssue(result) ?? result.fields[0];
  const sourceErr = targetField?.status === "SOURCE_DISCREPANCY" ? targetField : undefined;
  const abstained = targetField?.status === "ABSTAINED" ? targetField : undefined;
  const corrected = targetField?.status === "CORRECTED" ? targetField : undefined;
  const unverified = result.fields.some((f) => f.status === "UNVERIFIED");
  const initVal = targetField?.display_initial ?? "—";
  const verVal = targetField?.display_verified ?? "—";
  const diffNum =
    targetField &&
    typeof targetField.initial_value === "number" &&
    typeof targetField.verified_value === "number"
      ? Math.abs(targetField.initial_value - targetField.verified_value)
      : null;

  const steps = [
    {
      title: "1. Initial Extraction",
      body: targetField
        ? `The document AI read ${targetField.label} as ${initVal} (${result.doc_id}). Schema validation alone cannot tell whether this number is accurate.`
        : `Initial extraction completed for ${result.doc_id}.`,
    },
    {
      title: "2. Mathematical & Rule Check",
      body: unverified
        ? `You are viewing baseline mode (${result.mode}), which skips verification checks. Switch to B4 (Full Pramaan) in Advanced Settings to run arithmetic and cross-field rules.`
        : result.constraint_graph.violated_constraints.length > 0
          ? `Pramaan detected a constraint violation (${result.constraint_graph.violated_constraints[0]}) and localized the suspect field.`
          : corrected
            ? `Initial arithmetic failed on ${corrected.label}; Pramaan localized ${corrected.label} without blaming valid fields like Subtotal or GST.`
            : "All line-item and document-total equations satisfied the deterministic constraint graph.",
    },
    {
      title: "3. Visual Evidence Re-read",
      body: unverified
        ? "Visual re-reading is disabled in baseline modes B0–B2."
        : sourceErr
          ? `Cropped re-reads confirmed the printed document literally shows ${verVal}—proving the error is on the vendor's paper, not in AI reading.`
          : abstained
            ? `Cropped re-reads could not read ${abstained.label} with sufficient confidence, so Pramaan refuses to guess.`
            : corrected
              ? `Targeted cropped and contrast-enhanced re-reads recovered ${verVal}${diffNum ? ` (catching a ${formatInr(diffNum)} discrepancy)` : ""}.`
              : "All values are consistent with the extracted document structure.",
    },
    {
      title: "4. Final Decision",
      body:
        result.decision === "ACCEPT"
          ? unverified
            ? `Baseline mode (${result.mode}) accepts without verification.`
            : `Decision: ACCEPT. Every check passed and ${result.doc_id} is safe for automated downstream processing.`
          : `Decision: ${result.decision}. Pramaan routes this document to human review so no silent error enters your accounting system.`,
    },
  ];

  const current = steps[step];

  return (
    <div className="rounded-md border border-zinc-200 bg-zinc-50 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
            Step {step + 1} / {steps.length}
          </span>
          <span className="text-xs font-semibold text-zinc-900">{current.title}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={step === 0}
            className="inline-flex items-center gap-0.5 rounded border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Previous
          </button>
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
            disabled={step === steps.length - 1}
            className="inline-flex items-center gap-0.5 rounded border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setStep(0)}
            title="Restart walkthrough"
            className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
          >
            <RotateCcw className="h-3 w-3" />
            Restart
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-800"
          >
            Skip
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-zinc-700">{current.body}</p>
    </div>
  );
}
