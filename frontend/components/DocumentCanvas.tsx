"use client";

import React, { useState } from "react";
import { Eye, EyeOff, ZoomIn, ZoomOut } from "lucide-react";
import type { EvidenceBackedField, VerificationResult } from "@/lib/types";

interface Props {
  result: VerificationResult | null;
  selectedField: string | null;
  onSelectField: (field: string) => void;
}

const STATUS_STROKE: Record<string, string> = {
  ACCEPTED: "#15803d",
  CORRECTED: "#b45309",
  ABSTAINED: "#b91c1c",
  SOURCE_DISCREPANCY: "#b91c1c",
};

const STATUS_FILL: Record<string, string> = {
  ACCEPTED: "rgba(21, 128, 61, 0.08)",
  CORRECTED: "rgba(180, 83, 9, 0.12)",
  ABSTAINED: "rgba(185, 28, 28, 0.12)",
  SOURCE_DISCREPANCY: "rgba(185, 28, 28, 0.12)",
};

export function DocumentCanvas({ result, selectedField, onSelectField }: Props) {
  const [showBoxes, setShowBoxes] = useState(true);
  const [zoom, setZoom] = useState<number>(1);

  if (!result) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        Select a document from the queue to inspect.
      </div>
    );
  }

  const activeField: EvidenceBackedField | undefined = result.fields.find(
    (f) => f.field === selectedField
  );

  return (
    <div className="flex h-full flex-col bg-[#F3F3F0]">
      {/* Canvas Toolbar */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-4">
        <div className="flex items-center gap-3 text-xs text-zinc-600">
          <span className="font-mono font-medium text-zinc-900">{result.doc_id}</span>
          <span className="text-zinc-300">|</span>
          <span>840 × 1080 px</span>
          <span className="text-zinc-300">|</span>
          <span className="tabular-nums">{result.inference_calls} inference call(s)</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowBoxes((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            {showBoxes ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {showBoxes ? "Overlays On" : "Overlays Off"}
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.15).toFixed(2)))}
            className="rounded border border-zinc-200 bg-white p-1 text-zinc-700 hover:bg-zinc-50"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-xs tabular-nums text-zinc-600">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.5, +(z + 0.15).toFixed(2)))}
            className="rounded border border-zinc-200 bg-white p-1 text-zinc-700 hover:bg-zinc-50"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Document Viewport */}
      <div className="flex-1 overflow-auto p-6">
        <div
          className="relative mx-auto border border-zinc-300 bg-white shadow-sm transition-transform duration-150"
          style={{
            width: 840 * zoom,
            height: 1080 * zoom,
          }}
        >
          <img
            src={result.image_url}
            alt={result.doc_id}
            className="h-full w-full select-none object-contain"
            draggable={false}
          />
          {showBoxes && (
            <svg
              viewBox="0 0 840 1080"
              className="pointer-events-auto absolute inset-0 h-full w-full"
            >
              {result.fields.map((f) => {
                if (!f.evidence?.bbox) return null;
                const [x1, y1, x2, y2] = f.evidence.bbox;
                const isSelected = f.field === selectedField;
                const stroke = STATUS_STROKE[f.status] ?? "#52525b";
                const fill = isSelected
                  ? STATUS_FILL[f.status] ?? "rgba(24,24,27,0.08)"
                  : "transparent";
                return (
                  <g
                    key={f.field}
                    onClick={() => onSelectField(f.field)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={x1}
                      y={y1}
                      width={Math.max(4, x2 - x1)}
                      height={Math.max(4, y2 - y1)}
                      rx={3}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isSelected ? 2.5 : 1.25}
                      strokeDasharray={f.status === "ACCEPTED" && !isSelected ? "3 2" : undefined}
                    />
                    {isSelected && (
                      <text
                        x={x1}
                        y={Math.max(14, y1 - 6)}
                        fill={stroke}
                        fontSize={11}
                        fontWeight={600}
                        fontFamily="var(--font-mono)"
                      >
                        {f.field} [{f.status}]
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </div>

      {/* Counterfactual Evidence Strip */}
      {activeField && activeField.counterfactuals.length > 0 && (
        <div className="shrink-0 border-t border-zinc-200 bg-white px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-xs font-medium text-zinc-800">
              Counterfactual Visual Verification —{" "}
              <span className="font-mono text-zinc-600">{activeField.field}</span>
            </div>
            <div className="font-mono text-[11px] text-zinc-500">
              Targeted crops sent to Patram 1.5
            </div>
          </div>
          <div className="grid grid-cols-4 gap-3">
            {activeField.counterfactuals.map((cf) => (
              <div
                key={cf.variant}
                className="flex flex-col justify-between rounded border border-zinc-200 bg-zinc-50 p-2"
              >
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-mono text-[11px] font-medium text-zinc-700">
                    {cf.variant}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                    {(cf.confidence * 100).toFixed(0)}%
                  </span>
                </div>
                {cf.image_url && (
                  <div className="mb-1.5 flex h-12 items-center justify-center overflow-hidden rounded border border-zinc-200 bg-white">
                    <img
                      src={cf.image_url}
                      alt={cf.variant}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                )}
                <div className="truncate font-mono text-xs font-semibold tabular-nums text-zinc-900">
                  {cf.raw_text}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
