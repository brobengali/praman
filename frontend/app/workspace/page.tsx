"use client";

import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import WorkspaceApp from "@/components/WorkspaceApp";

function WorkspaceInner() {
  const params = useSearchParams();
  const doc = params.get("doc") ?? undefined;
  const uploadId = params.get("uploadId") ?? undefined;
  const rawTab = params.get("tab");
  const tab =
    rawTab === "upload" || rawTab === "samples" || rawTab === "how_it_works" || rawTab === "performance"
      ? rawTab
      : undefined;

  return <WorkspaceApp initialDocId={doc} initialTab={tab} initialUploadId={uploadId} />;
}

export default function WorkspacePage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center bg-[#FAFAF8] text-sm text-zinc-600">
          Loading Pramaan workspace...
        </div>
      }
    >
      <WorkspaceInner />
    </Suspense>
  );
}
