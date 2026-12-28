import type { EvidenceBackedField, FieldStatus, VerificationResult } from "./types";

const STATUS_RANK: Record<FieldStatus, number> = {
  SOURCE_DISCREPANCY: 0,
  ABSTAINED: 1,
  CORRECTED: 2,
  UNVERIFIED: 3,
  ACCEPTED: 4,
};

export function compareFieldsByPriority(a: EvidenceBackedField, b: EvidenceBackedField): number {
  const rankDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
  if (rankDiff !== 0) return rankDiff;

  const aMissing = a.verified_value === null ? 0 : 1;
  const bMissing = b.verified_value === null ? 0 : 1;
  if (aMissing !== bMissing) return aMissing - bMissing;

  const aVisFail = a.checks.visual_consistency === false ? 0 : 1;
  const bVisFail = b.checks.visual_consistency === false ? 0 : 1;
  if (aVisFail !== bVisFail) return aVisFail - bVisFail;

  const aHasEvidence = a.counterfactuals.length > 0 ? 0 : 1;
  const bHasEvidence = b.counterfactuals.length > 0 ? 0 : 1;
  if (aHasEvidence !== bHasEvidence) return aHasEvidence - bHasEvidence;

  return b.risk_score - a.risk_score;
}

export function sortFieldsByPriority(fields: EvidenceBackedField[]): EvidenceBackedField[] {
  return [...fields].sort(compareFieldsByPriority);
}

export function selectPrimaryIssue(result: VerificationResult): EvidenceBackedField | null {
  if (!result.fields || result.fields.length === 0) return null;
  const sorted = sortFieldsByPriority(result.fields);
  const flagged = sorted.find((f) => f.status !== "ACCEPTED");
  return flagged ?? sorted.find((f) => f.field === "invoice_total") ?? sorted[0];
}
