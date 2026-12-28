"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BenchmarkView } from "@/components/BenchmarkView";
import type { BenchmarkResponse } from "@/lib/types";

export default function BenchmarksPage() {
  const [data, setData] = useState<BenchmarkResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [split, setSplit] = useState("");

  const loadBenchmark = useCallback(async (splitVal: string, refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (splitVal) params.set("split", splitVal);
      if (refresh) params.set("refresh", "true");
      const res = await fetch(`/api/benchmark?${params.toString()}`);
      if (!res.ok) throw new Error(`Benchmark request failed (${res.status})`);
      setData(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load benchmark");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBenchmark("");
  }, [loadBenchmark]);

  return (
    <div className="min-h-screen bg-[#FAFAF8] text-[#101828]">
      <header className="sticky top-0 z-30 border-b border-[#E4E7EC] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#667085] hover:text-[#101828]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </Link>
            <span className="text-[#E4E7EC]">|</span>
            <span className="text-sm font-semibold text-[#101828]">Pramaan Benchmarks</span>
          </div>
          <Link
            href="/workspace"
            className="rounded-md bg-[#087F5B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#06694B]"
          >
            Open Workspace
          </Link>
        </div>
      </header>

      <BenchmarkView
        data={data}
        loading={loading}
        error={error}
        split={split}
        onSplitChange={(s) => {
          setSplit(s);
          loadBenchmark(s, true);
        }}
        onRefresh={() => loadBenchmark(split, true)}
      />
    </div>
  );
}
