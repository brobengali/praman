"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  FileSearch,
  GitBranch,
  HelpCircle,
  Menu,
  ScanText,
  ShieldCheck,
  X,
} from "lucide-react";
import { HeroInvoiceDemo } from "@/components/landing/HeroInvoiceDemo";
import { LandingUploadSection } from "@/components/landing/LandingUploadSection";
import { ThreeDecisionsSection } from "@/components/landing/ThreeDecisionsSection";
import type { BenchmarkResponse, DocumentSummary, DocumentsListResponse } from "@/lib/types";

function PramaanLogoMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="3" y="2.5" width="14" height="19" rx="2.5" stroke="#101828" strokeWidth="1.75" />
      <path d="M6.5 8H13.5M6.5 11.5H11" stroke="#667085" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="17" cy="17" r="4.5" fill="#087F5B" stroke="#FAFAF8" strokeWidth="1.5" />
      <path
        d="M15.2 17L16.4 18.2L18.9 15.7"
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function LandingPage() {
  const [mobileMenu, setMobileMenu] = useState(false);
  const [patramLive, setPatramLive] = useState<boolean | null>(null);
  const [maxUploadMb, setMaxUploadMb] = useState<number>(10);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [benchmark, setBenchmark] = useState<BenchmarkResponse | null>(null);
  const [benchError, setBenchError] = useState(false);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => {
        setPatramLive(Boolean(h?.patram_remote_configured));
        if (typeof h?.max_upload_mb === "number") setMaxUploadMb(h.max_upload_mb);
      })
      .catch(() => setPatramLive(false));

    fetch("/api/documents?limit=20")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: DocumentsListResponse | null) => {
        if (d?.documents) setDocs(d.documents);
      })
      .catch(() => {});

    fetch("/api/benchmark")
      .then((r) => (r.ok ? r.json() : null))
      .then((b: BenchmarkResponse | null) => {
        if (b) setBenchmark(b);
        else setBenchError(true);
      })
      .catch(() => setBenchError(true));
  }, []);

  const sampleCards = useMemo(() => {
    const id1 =
      docs.find((d) => d.doc_id === "INV-2026-0042")?.doc_id ??
      docs.find((d) => d.corruption === "digit_shift_10x")?.doc_id ??
      "INV-2026-0042";
    const id2 =
      docs.find((d) => d.doc_id === "INV-2026-0008")?.doc_id ??
      docs.find((d) => d.is_source_error)?.doc_id ??
      "INV-2026-0008";
    const id3 =
      docs.find((d) => d.doc_id === "PO-2026-0009")?.doc_id ??
      docs.find((d) => d.corruption === "missing_info")?.doc_id ??
      "PO-2026-0009";

    return [
      {
        id: id1,
        title: "Incorrect extraction",
        description: "An extra zero changes ₹14,160 into ₹1,41,600.",
        accent: "border-l-4 border-l-amber-500",
        badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
        badgeText: "Corrected",
        icon: <FileSearch className="h-4 w-4 text-amber-700" />,
      },
      {
        id: id2,
        title: "Incorrect invoice",
        description: "The printed total disagrees with the calculation.",
        accent: "border-l-4 border-l-red-600",
        badgeClass: "bg-red-50 text-red-900 border-red-200",
        badgeText: "Flagged for review",
        icon: <AlertTriangle className="h-4 w-4 text-red-700" />,
      },
      {
        id: id3,
        title: "Missing information",
        description: "An unreadable value requires human review.",
        accent: "border-l-4 border-l-zinc-500",
        badgeClass: "bg-zinc-100 text-zinc-800 border-zinc-300",
        badgeText: "Abstained",
        icon: <HelpCircle className="h-4 w-4 text-zinc-600" />,
      },
    ];
  }, [docs]);

  const b4 = benchmark?.baselines.find((b) => b.mode === "B4");
  const b0 = benchmark?.baselines.find((b) => b.mode === "B0");
  const correctionAcc = b4 ? +(100 - b4.false_correction_rate).toFixed(2) : null;

  return (
    <div className="min-h-screen bg-[#FAFAF8] text-[#101828]">
      {/* SECTION 1 — NAVBAR */}
      <header className="sticky top-0 z-40 border-b border-[#E4E7EC] bg-[#FAFAF8]/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <PramaanLogoMark />
            <span className="text-sm font-semibold tracking-tight text-[#101828]">
              Pramaan
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-[#667085] md:flex">
            <a href="#how-it-works" className="hover:text-[#101828]">
              How it works
            </a>
            <a href="#examples" className="hover:text-[#101828]">
              Examples
            </a>
            <Link href="/benchmarks" className="hover:text-[#101828]">
              Benchmarks
            </Link>
            <a
              href="https://github.com/brobengali/praman"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#101828]"
            >
              GitHub
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/workspace"
              className="rounded-md bg-[#087F5B] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#06694B] focus:outline-none focus:ring-2 focus:ring-[#087F5B] focus:ring-offset-2 sm:text-sm"
            >
              Open Workspace
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenu((v) => !v)}
              aria-label="Toggle navigation menu"
              className="rounded-md border border-[#E4E7EC] bg-white p-1.5 text-[#101828] md:hidden"
            >
              {mobileMenu ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileMenu && (
          <div className="border-t border-[#E4E7EC] bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-2.5 text-sm font-medium text-[#667085]">
              <a href="#how-it-works" onClick={() => setMobileMenu(false)}>
                How it works
              </a>
              <a href="#examples" onClick={() => setMobileMenu(false)}>
                Examples
              </a>
              <Link href="/benchmarks" onClick={() => setMobileMenu(false)}>
                Benchmarks
              </Link>
              <a
                href="https://github.com/brobengali/praman"
                target="_blank"
                rel="noreferrer"
              >
                GitHub
              </a>
            </div>
          </div>
        )}
      </header>

      {/* SECTION 2 — HERO */}
      <section className="py-12 sm:py-20">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <span className="inline-block rounded-full border border-[#E4E7EC] bg-white px-3 py-1 text-xs font-medium text-[#667085]">
              Self-Verifying Document Intelligence
            </span>

            <h1 className="mt-5 text-3xl font-semibold tracking-tight text-[#101828] [text-wrap:balance] sm:text-5xl sm:leading-[1.12]">
              AI reads documents.
              <br />
              <span className="text-[#087F5B]">Pramaan checks if it&apos;s right.</span>
            </h1>

            <p className="mt-4 max-w-lg text-base leading-relaxed text-[#667085]">
              Catch incorrect extractions, calculation errors and missing information before they
              become expensive mistakes.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              {patramLive ? (
                <>
                  <a
                    href="#upload-section"
                    className="inline-flex items-center gap-2 rounded-md bg-[#087F5B] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#06694B] focus:outline-none focus:ring-2 focus:ring-[#087F5B] focus:ring-offset-2"
                  >
                    Upload Your Document
                    <ArrowRight className="h-4 w-4" />
                  </a>
                  <Link
                    href="/workspace"
                    className="inline-flex items-center gap-2 rounded-md border border-[#E4E7EC] bg-white px-5 py-2.5 text-sm font-medium text-[#101828] transition-colors hover:bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-[#087F5B] focus:ring-offset-2"
                  >
                    Try Interactive Demo
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    href="/workspace"
                    className="inline-flex items-center gap-2 rounded-md bg-[#087F5B] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#06694B] focus:outline-none focus:ring-2 focus:ring-[#087F5B] focus:ring-offset-2"
                  >
                    Try Interactive Demo
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <a
                    href="#upload-section"
                    className="inline-flex items-center gap-2 rounded-md border border-[#E4E7EC] bg-white px-5 py-2.5 text-sm font-medium text-[#101828] transition-colors hover:bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-[#087F5B] focus:ring-offset-2"
                  >
                    Upload Your Document
                  </a>
                </>
              )}
            </div>
          </div>

          <div className="lg:col-span-6">
            <HeroInvoiceDemo />
          </div>
        </div>
      </section>

      {/* Order Guided Examples above Upload when automatic extraction is unavailable */}
      {patramLive ? (
        <>
          <LandingUploadSection patramLive={patramLive} maxUploadMb={maxUploadMb} />
          <section id="examples" className="border-t border-[#E4E7EC] bg-[#FAFAF8] py-16 sm:py-20">
            <div className="mx-auto max-w-5xl px-4 sm:px-6">
              <div className="max-w-2xl">
                <h2 className="text-2xl font-semibold tracking-tight text-[#101828] sm:text-3xl">
                  No document? Explore an example.
                </h2>
                <p className="mt-2 text-sm text-[#667085] sm:text-base">
                  Open any of these three synthetic scenarios directly in the verification workspace.
                </p>
              </div>
              <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
                {sampleCards.map((card) => (
                  <Link
                    key={card.id}
                    href={`/workspace?doc=${encodeURIComponent(card.id)}`}
                    className={`group flex flex-col justify-between rounded-xl border border-[#E4E7EC] bg-white p-5 transition-shadow hover:shadow-md focus:outline-none focus:ring-2 focus:ring-[#087F5B] ${card.accent}`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-medium ${card.badgeClass}`}
                        >
                          {card.icon}
                          {card.badgeText}
                        </span>
                        <span className="font-mono text-xs text-[#667085]">{card.id}</span>
                      </div>
                      <h3 className="mt-4 text-base font-semibold text-[#101828]">{card.title}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-[#667085]">
                        {card.description}
                      </p>
                    </div>
                    <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#087F5B] group-hover:underline">
                      Inspect in workspace
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        </>
      ) : (
        <>
          <section id="examples" className="border-t border-[#E4E7EC] bg-[#FAFAF8] py-16 sm:py-20">
            <div className="mx-auto max-w-5xl px-4 sm:px-6">
              <div className="max-w-2xl">
                <h2 className="text-2xl font-semibold tracking-tight text-[#101828] sm:text-3xl">
                  No document? Explore an example.
                </h2>
                <p className="mt-2 text-sm text-[#667085] sm:text-base">
                  Open any of these three synthetic scenarios directly in the verification workspace.
                </p>
              </div>
              <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
                {sampleCards.map((card) => (
                  <Link
                    key={card.id}
                    href={`/workspace?doc=${encodeURIComponent(card.id)}`}
                    className={`group flex flex-col justify-between rounded-xl border border-[#E4E7EC] bg-white p-5 transition-shadow hover:shadow-md focus:outline-none focus:ring-2 focus:ring-[#087F5B] ${card.accent}`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-medium ${card.badgeClass}`}
                        >
                          {card.icon}
                          {card.badgeText}
                        </span>
                        <span className="font-mono text-xs text-[#667085]">{card.id}</span>
                      </div>
                      <h3 className="mt-4 text-base font-semibold text-[#101828]">{card.title}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-[#667085]">
                        {card.description}
                      </p>
                    </div>
                    <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#087F5B] group-hover:underline">
                      Inspect in workspace
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
          <LandingUploadSection patramLive={patramLive} maxUploadMb={maxUploadMb} />
        </>
      )}

      {/* SECTION 5 — HOW IT WORKS */}
      <section id="how-it-works" className="border-t border-[#E4E7EC] bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-semibold tracking-tight text-[#101828] sm:text-3xl">
              Every extracted value must earn its trust.
            </h2>
            <p className="mt-2 text-sm text-[#667085] sm:text-base">
              Three deterministic stages sit between raw model output and your accounting system.
            </p>
          </div>

          <div className="relative mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {/* Subtle connecting line on desktop */}
            <div
              aria-hidden="true"
              className="absolute left-12 right-12 top-9 hidden h-px bg-[#E4E7EC] md:block"
            />

            {[
              {
                num: "01",
                title: "Extract",
                desc: "Patram 1.5 reads line items, taxes, totals, dates, and GSTINs from page images.",
                icon: <ScanText className="h-5 w-5 text-[#087F5B]" />,
              },
              {
                num: "02",
                title: "Verify",
                desc: "A deterministic rule engine and constraint graph validate every arithmetic and logical relationship.",
                icon: <GitBranch className="h-5 w-5 text-[#087F5B]" />,
              },
              {
                num: "03",
                title: "Resolve",
                desc: "Suspect fields trigger one targeted crop re-read—accepting verified fixes or routing ambiguities to a human.",
                icon: <ShieldCheck className="h-5 w-5 text-[#087F5B]" />,
              },
            ].map((step) => (
              <div
                key={step.num}
                className="relative rounded-xl border border-[#E4E7EC] bg-[#FAFAF8] p-6"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E4E7EC] bg-white">
                    {step.icon}
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#667085]">
                    {step.num}
                  </span>
                </div>
                <h3 className="mt-4 text-base font-semibold text-[#101828]">{step.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#667085]">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 6 — PRODUCT DIFFERENTIATION */}
      <ThreeDecisionsSection />

      {/* SECTION 7 — BENCHMARKS */}
      <section className="border-t border-[#E4E7EC] bg-[#FAFAF8] py-16 sm:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-[#101828] sm:text-3xl">
                How reliable is Pramaan?
              </h2>
              <p className="mt-2 text-sm text-[#667085] sm:text-base">
                {benchmark
                  ? `Measured on ${benchmark.document_count} documents · Dataset: ${benchmark.dataset_type ?? "synthetic_stress_bench"} · Mode: ${benchmark.execution_mode ?? "synthetic"}`
                  : benchError
                    ? "Benchmark API is currently unreachable. Open the benchmark page to retry."
                    : "Loading live benchmark metrics from /api/benchmark..."}
              </p>
            </div>
            <Link
              href="/benchmarks"
              className="inline-flex items-center gap-2 rounded-md border border-[#E4E7EC] bg-white px-4 py-2 text-sm font-medium text-[#101828] hover:bg-zinc-50"
            >
              Explore full benchmark
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {b4 && b0 ? (
            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
                <div className="text-xs font-medium text-[#667085]">Silent error rate</div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-semibold tabular-nums text-[#087F5B]">
                    {b4.silent_error_rate.toFixed(2)}%
                  </span>
                  <span className="font-mono text-xs text-[#667085]">
                    from {b0.silent_error_rate.toFixed(2)}%
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
                <div className="text-xs font-medium text-[#667085]">Automatic coverage</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#101828]">
                  {b4.automatic_coverage.toFixed(1)}%
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
                <div className="text-xs font-medium text-[#667085]">Documents evaluated</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#101828]">
                  {benchmark?.document_count}
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
                <div className="text-xs font-medium text-[#667085]">Correction accuracy</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#101828]">
                  {correctionAcc !== null ? `${correctionAcc.toFixed(2)}%` : "—"}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-xl border border-[#E4E7EC] bg-white"
                />
              ))}
            </div>
          )}

          <p className="mt-4 text-xs leading-relaxed text-[#667085]">
            <span className="font-semibold text-[#101828]">Limitations:</span> Benchmark metrics
            above reflect deterministic synthetic stress-test fixtures (
            <span className="font-mono">{benchmark?.execution_mode ?? "synthetic"}</span> mode) and
            are not live Patram 1.5 GPU inference measurements.
          </p>
        </div>
      </section>

      {/* SECTION 8 — FINAL CTA */}
      <section className="border-t border-[#E4E7EC] bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-3xl px-4 text-center sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight text-[#101828] sm:text-3xl">
            Know which values you can trust.
          </h2>
          <p className="mt-3 text-sm text-[#667085] sm:text-base">
            Inspect every extracted field with mathematical checks, visual evidence, and selective
            abstention.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/workspace?tab=upload"
              className="inline-flex items-center gap-2 rounded-md bg-[#087F5B] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#06694B]"
            >
              Verify a Document
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/workspace"
              className="inline-flex items-center gap-2 rounded-md border border-[#E4E7EC] bg-white px-5 py-2.5 text-sm font-medium text-[#101828] hover:bg-[#FAFAF8]"
            >
              Explore Samples
            </Link>
          </div>
        </div>
      </section>

      {/* SECTION 9 — FOOTER */}
      <footer className="border-t border-[#E4E7EC] bg-[#FAFAF8] py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 text-xs text-[#667085] sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2.5">
            <PramaanLogoMark />
            <span>
              <strong className="font-semibold text-[#101828]">Pramaan</strong> · BharatGen Patram
              Innovision Hackathon (Track 3 — Zero Silent Errors)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a
              href="https://github.com/brobengali/praman"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#101828]"
            >
              GitHub Repository
            </a>
            <a
              href="https://github.com/brobengali/praman#readme"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#101828]"
            >
              Documentation
            </a>
            <Link href="/benchmarks" className="hover:text-[#101828]">
              Benchmarks
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
