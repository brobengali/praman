"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, HelpCircle } from "lucide-react";

type DecisionKey = "correct" | "flag" | "abstain";

const CASES: Record<
  DecisionKey,
  {
    label: string;
    decision: string;
    badgeClass: string;
    title: string;
    summary: string;
    original: string;
    expected: string;
    outcome: string;
    note: string;
  }
> = {
  correct: {
    label: "Extraction error → Correct",
    decision: "Corrected & Accepted",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-900",
    title: "AI misread a digit or decimal",
    summary:
      "The paper invoice clearly prints ₹14,160, but full-page extraction read ₹1,41,600.",
    original: "₹1,41,600",
    expected: "₹12,000 + ₹2,160 = ₹14,160",
    outcome: "₹14,160 (Verified)",
    note: "Targeted re-read of the cropped total region confirms ₹14,160 and resolves the equation.",
  },
  flag: {
    label: "Source document error → Flag for review",
    decision: "Flagged for Human Review",
    badgeClass: "border-red-200 bg-red-50 text-red-900",
    title: "The printed bill itself has wrong math",
    summary:
      "Cropped re-reads confirm the vendor's paper literally prints ₹29,820 even though Subtotal + GST equals ₹28,320.",
    original: "₹29,820 (Printed)",
    expected: "₹24,000 + ₹4,320 = ₹28,320",
    outcome: "₹29,820 (Discrepancy Flagged)",
    note: "Pramaan preserves the faithful printed figure and routes the invoice to finance review—never silently altering a vendor's bill.",
  },
  abstain: {
    label: "Missing information → Abstain",
    decision: "Abstained",
    badgeClass: "border-zinc-300 bg-zinc-100 text-zinc-800",
    title: "A stamp, blur, or blank field hides the number",
    summary:
      "When cropped re-reads return low confidence or unreadable digits, Pramaan refuses to guess.",
    original: "Unreadable / Missing",
    expected: "Cannot be verified visually",
    outcome: "Abstained (Human Entry)",
    note: "Routing unreadable fields to a human prevents fabricated numbers from entering downstream ERP workflows.",
  },
};

export function ThreeDecisionsSection() {
  const [selected, setSelected] = useState<DecisionKey>("correct");
  const active = CASES[selected];

  return (
    <section className="border-t border-[#E4E7EC] bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-semibold tracking-tight text-[#101828] sm:text-3xl">
            Three mistakes. Three different decisions.
          </h2>
          <p className="mt-2 text-sm text-[#667085] sm:text-base">
            Not every discrepancy should be auto-corrected. Pramaan separates model mistakes from
            source-document errors and unreadable scans.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Selector Tabs */}
          <div className="flex flex-col gap-2.5 lg:col-span-5">
            {(["correct", "flag", "abstain"] as DecisionKey[]).map((key) => {
              const item = CASES[key];
              const isSel = key === selected;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelected(key)}
                  className={`rounded-lg border p-4 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-[#087F5B] ${
                    isSel
                      ? "border-[#087F5B] bg-[#FAFAF8]"
                      : "border-[#E4E7EC] bg-white hover:bg-[#FAFAF8]"
                  }`}
                >
                  <div className="text-sm font-semibold text-[#101828]">{item.label}</div>
                  <div className="mt-1 text-xs text-[#667085]">{item.title}</div>
                </button>
              );
            })}
          </div>

          {/* Visual Example Card */}
          <div className="rounded-xl border border-[#E4E7EC] bg-[#FAFAF8] p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E7EC] pb-3">
              <span className="text-sm font-semibold text-[#101828]">{active.title}</span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${active.badgeClass}`}
              >
                {selected === "correct" && <CheckCircle2 className="h-3.5 w-3.5" />}
                {selected === "flag" && <AlertTriangle className="h-3.5 w-3.5" />}
                {selected === "abstain" && <HelpCircle className="h-3.5 w-3.5" />}
                {active.decision}
              </span>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-[#667085]">{active.summary}</p>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-[#E4E7EC] bg-white p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                  Initial Read
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-[#101828]">
                  {active.original}
                </div>
              </div>
              <div className="rounded-lg border border-[#E4E7EC] bg-white p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                  Math Check
                </div>
                <div className="mt-1 font-mono text-xs font-medium text-[#101828]">
                  {active.expected}
                </div>
              </div>
              <div className="rounded-lg border border-[#E4E7EC] bg-white p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#667085]">
                  Pramaan Output
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-[#087F5B]">
                  {active.outcome}
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-[#E4E7EC] bg-white p-3 text-xs leading-relaxed text-[#667085]">
              {active.note}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
