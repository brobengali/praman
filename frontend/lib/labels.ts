import type { ExecutionMode, FieldStatus, PipelineMode } from "./types";

export const CORRUPTION_LABELS: Record<string, string> = {
  none: "Clean Document",
  digit_shift_10x: "10× Digit Shift",
  missing_decimal: "Missing Decimal",
  ocr_confusable: "Similar Characters (O/0, I/1)",
  motion_blur: "Blurry Scan",
  stamp_occlusion: "Stamp Overlap",
  rotated_scan: "Rotated Scan",
  source_math_error: "Printed Calculation Error",
  missing_info: "Missing Information",
};

export const STATUS_LABELS: Record<FieldStatus, string> = {
  SOURCE_DISCREPANCY: "Printed Calculation Error",
  ABSTAINED: "Needs Human Check",
  CORRECTED: "Corrected by Pramaan",
  ACCEPTED: "Verified",
  UNVERIFIED: "Unverified",
};

export const MODE_LABELS: Record<PipelineMode, string> = {
  B0: "B0 · Standard Extraction (No Checks)",
  B1: "B1 · Improved Prompt Only",
  B2: "B2 · Majority Voting (3× Full Page)",
  B3: "B3 · Deterministic Rules Only",
  B4: "B4 · Full Pramaan Verification",
};

export const VARIANT_LABELS: Record<string, string> = {
  original: "Original Page",
  cropped: "Cropped Region",
  contrast_enhanced: "Contrast Enhanced",
  upscaled_2x: "2× Upscaled Crop",
  alt_prompt: "Alternate Prompt",
};

export const EXECUTION_MODE_META: Record<
  ExecutionMode,
  { label: string; description: string; badgeClass: string }
> = {
  live: {
    label: "Live Patram 1.5",
    description: "Connected to live Patram 1.5 inference endpoint",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  recorded: {
    label: "Recorded Model Output",
    description: "Cached outputs from a prior Patram 1.5 run",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-800",
  },
  synthetic: {
    label: "Synthetic Mode",
    description: "Deterministic synthetic stress-test fixtures (no live GPU attached)",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-900",
  },
};

export function formatInr(value: number): string {
  const neg = value < 0;
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return `${neg ? "-" : ""}₹${formatted}`;
}
