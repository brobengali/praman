export type PipelineMode = "B0" | "B1" | "B2" | "B3" | "B4";

export type ExecutionMode = "live" | "recorded" | "synthetic";

export type FieldStatus = "ACCEPTED" | "CORRECTED" | "ABSTAINED" | "SOURCE_DISCREPANCY" | "UNVERIFIED";

export type VerificationDecision = "ACCEPT" | "RETRY" | "ABSTAIN";

export interface SplitCounts {
  all: number;
  development: number;
  calibration: number;
  hidden_test: number;
}

export interface DocumentSummary {
  doc_id: string;
  doc_type: "gst_invoice" | "purchase_order";
  split: string;
  corruption: string;
  corrupted_field: string | null;
  is_source_error: boolean;
  vendor_name: string;
  total: number;
  image_url: string;
}

export interface DocumentsListResponse {
  count: number;
  total_documents?: number;
  split_counts?: SplitCounts;
  execution_mode?: ExecutionMode;
  documents: DocumentSummary[];
}

export interface CounterfactualReading {
  variant: "original" | "cropped" | "contrast_enhanced" | "upscaled_2x" | "alt_prompt";
  raw_text: string;
  parsed_value: number | string | null;
  confidence: number;
  image_url: string | null;
  image_data_url?: string | null;
}

export interface EvidenceBackedField {
  field: string;
  label: string;
  initial_value: number | string | null;
  verified_value: number | string | null;
  display_initial: string;
  display_verified: string;
  status: FieldStatus;
  checks: {
    arithmetic: boolean | null;
    visual_consistency: boolean | null;
    cross_field: boolean | null;
  };
  evidence: {
    page: number;
    bbox: [number, number, number, number];
  } | null;
  risk_score: number;
  retry_count: number;
  counterfactuals: CounterfactualReading[];
  notes: string[];
}

export interface ConstraintNode {
  id: string;
  label: string;
  value: number | null;
  status: "valid" | "violated" | "suspect" | "corrected";
}

export interface ConstraintEdge {
  source: string;
  target: string;
  relation: string;
  satisfied: boolean;
  residual: number;
}

export interface ConstraintGraphSnapshot {
  nodes: ConstraintNode[];
  edges: ConstraintEdge[];
  violated_constraints: string[];
  suspect_fields: string[];
}

export interface VerificationResult {
  doc_id: string;
  doc_type: string;
  mode: PipelineMode;
  execution_mode?: ExecutionMode;
  decision: VerificationDecision;
  overall_risk: number;
  inference_calls: number;
  latency_ms: number;
  image_url: string;
  fields: EvidenceBackedField[];
  constraint_graph: ConstraintGraphSnapshot;
  trace: string[];
}

export interface BaselineMetrics {
  mode: PipelineMode;
  documents: number;
  total_fields: number;
  field_accuracy: number;
  silent_error_rate: number;
  silent_error_reduction: number;
  automatic_coverage: number;
  accepted_field_accuracy: number;
  error_detection_recall: number;
  false_correction_rate: number;
  successful_corrections?: number;
  attempted_corrections?: number;
  avg_inference_calls: number;
  avg_latency_ms: number;
}

export interface BenchmarkResponse {
  split: string;
  document_count: number;
  total_dataset_documents?: number;
  split_counts?: SplitCounts;
  dataset_type?: string;
  execution_mode?: ExecutionMode;
  baselines: BaselineMetrics[];
  risk_coverage_curve: Array<{
    threshold: number;
    coverage: number;
    silent_error_rate: number;
  }>;
}
