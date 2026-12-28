"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, RotateCcw } from "lucide-react";

const TOTAL_STEPS = 6;

export function HeroInvoiceDemo() {
  const [step, setStep] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    if (mq.matches) {
      setStep(TOTAL_STEPS);
      return;
    }

    setStep(1);
    const timers: number[] = [];
    for (let s = 2; s <= TOTAL_STEPS; s++) {
      timers.push(window.setTimeout(() => setStep(s), (s - 1) * 900));
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  const replay = () => {
    if (reducedMotion) {
      setStep(TOTAL_STEPS);
      return;
    }
    setStep(1);
    for (let s = 2; s <= TOTAL_STEPS; s++) {
      window.setTimeout(() => setStep(s), (s - 1) * 900);
    }
  };

  const highlightWrong = step >= 1 && step < 4;
  const highlightInputs = step >= 2;
  const showFormula = step >= 3;
  const strikeWrong = step >= 4;
  const showVerified = step >= 5;
  const showBadge = step >= 6;

  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-sm">
      {/* Card Header */}
      <div className="flex items-center justify-between border-b border-[#E4E7EC] pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-[#101828]">
              INV-2026-0042
            </span>
            <span className="rounded border border-[#E4E7EC] bg-[#FAFAF8] px-2 py-0.5 text-[11px] font-medium text-[#667085]">
              Illustrative Sample
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#667085]">
            Bharat Precision Components Pvt. Ltd.
          </p>
        </div>

        <button
          type="button"
          onClick={replay}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E7EC] bg-white px-2.5 py-1 text-xs font-medium text-[#101828] hover:bg-[#FAFAF8] focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
        >
          <RotateCcw className="h-3 w-3" />
          Replay
        </button>
      </div>

      {/* Invoice Line Items */}
      <div className="mt-4 space-y-2.5 text-sm">
        <div className="flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs text-[#667085]">
          <span>Industrial Servo Controller Unit (12 × ₹1,000)</span>
          <span className="font-mono tabular-nums text-[#101828]">₹12,000</span>
        </div>

        <div
          className={`flex items-center justify-between rounded-md px-2.5 py-2 transition-colors duration-300 ${
            highlightInputs ? "bg-[#ECFDF5] ring-1 ring-[#087F5B]/30" : ""
          }`}
        >
          <span className="text-sm text-[#667085]">Subtotal</span>
          <span className="font-mono text-sm font-medium tabular-nums text-[#101828]">
            ₹12,000
          </span>
        </div>

        <div
          className={`flex items-center justify-between rounded-md px-2.5 py-2 transition-colors duration-300 ${
            highlightInputs ? "bg-[#ECFDF5] ring-1 ring-[#087F5B]/30" : ""
          }`}
        >
          <span className="text-sm text-[#667085]">GST (18%)</span>
          <span className="font-mono text-sm font-medium tabular-nums text-[#101828]">
            ₹2,160
          </span>
        </div>

        {/* Arithmetic Check Strip */}
        <div
          className={`rounded-md border px-3 py-2 font-mono text-xs transition-opacity duration-300 ${
            showFormula
              ? "border-[#087F5B]/30 bg-[#ECFDF5]/60 text-[#087F5B] opacity-100"
              : "border-transparent bg-transparent text-transparent opacity-0"
          }`}
        >
          Check: ₹12,000 + ₹2,160 = ₹14,160 (≠ ₹1,41,600)
        </div>

        {/* Total Comparison */}
        <div className="border-t border-[#E4E7EC] pt-3">
          <div
            className={`flex items-center justify-between rounded-md px-2.5 py-2 transition-colors duration-300 ${
              highlightWrong ? "bg-amber-50 ring-1 ring-amber-300" : ""
            }`}
          >
            <span className="text-xs font-medium text-[#667085]">Original extraction</span>
            <span
              className={`font-mono text-base font-semibold tabular-nums transition-colors ${
                strikeWrong ? "text-[#98A2B3] line-through" : "text-amber-700"
              }`}
            >
              ₹1,41,600
            </span>
          </div>

          <div className="mt-1.5 flex items-center justify-between rounded-md px-2.5 py-2">
            <span className="text-sm font-semibold text-[#101828]">Verified total</span>
            <div className="flex items-center gap-2.5">
              <span
                className={`font-mono text-lg font-semibold tabular-nums transition-opacity duration-300 ${
                  showVerified ? "text-[#087F5B] opacity-100" : "opacity-0"
                }`}
              >
                ₹14,160
              </span>
              {showBadge && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#087F5B]/30 bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-medium text-[#087F5B]">
                  <CheckCircle2 className="h-3 w-3" />
                  Corrected
                </span>
              )}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5">
            <span className="text-xs font-medium text-amber-950">
              Difference caught before payout
            </span>
            <span className="font-mono text-base font-bold tabular-nums text-amber-900">
              ₹1,27,440
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
