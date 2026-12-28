from __future__ import annotations

import base64
import time
from pathlib import Path
from typing import Literal

from .constraint_graph import evaluate_constraint_graph
from .indian_numbers import format_inr
from .patram_adapter import PatramClient
from .schemas import (
    BoundingBox,
    CounterfactualReading,
    EvidenceBackedField,
    ExtractedDocument,
    FieldChecks,
    FieldStatus,
    VerificationDecision,
    VerificationResult,
)
from .selective_predictor import RiskThresholds, compute_field_risk, decide_action
from .visual_verifier import compute_visual_consistency, generate_counterfactual_crops

PipelineMode = Literal["B0", "B1", "B2", "B3", "B4"]


def _get_doc_field_value(doc: ExtractedDocument, field_name: str) -> float | str | None:
    if field_name == "invoice_total":
        return doc.total
    if field_name.startswith("line_") and doc.line_items:
        parts = field_name.split("_")
        idx = int(parts[1])
        sub = "_".join(parts[2:])
        if idx < len(doc.line_items):
            item = doc.line_items[idx]
            if sub == "quantity":
                return item.quantity
            if sub == "unit_price":
                return item.unit_price
            if sub == "total":
                return item.line_total
    return getattr(doc, field_name, None)


def _set_doc_field_value(doc: ExtractedDocument, field_name: str, value: float) -> None:
    if field_name == "invoice_total":
        doc.total = value
    elif field_name == "subtotal":
        doc.subtotal = value
    elif field_name == "gst_amount":
        doc.gst_amount = value
    elif field_name == "discount":
        doc.discount = value
    elif field_name.startswith("line_") and doc.line_items:
        parts = field_name.split("_")
        idx = int(parts[1])
        sub = "_".join(parts[2:])
        if idx < len(doc.line_items):
            if sub == "quantity":
                doc.line_items[idx].quantity = value
            elif sub == "unit_price":
                doc.line_items[idx].unit_price = value
            elif sub == "total":
                doc.line_items[idx].line_total = value


def _build_field_list(doc: ExtractedDocument) -> list[tuple[str, str]]:
    fields: list[tuple[str, str]] = []
    for idx, _ in enumerate(doc.line_items):
        fields.append((f"line_{idx}_quantity", f"Item {idx + 1} Quantity"))
        fields.append((f"line_{idx}_unit_price", f"Item {idx + 1} Unit Price"))
        fields.append((f"line_{idx}_total", f"Item {idx + 1} Line Total"))
    fields.extend(
        [
            ("subtotal", "Subtotal"),
            ("gst_amount", "GST"),
            ("discount", "Discount"),
            ("invoice_total", "Total"),
        ]
    )
    return fields


def _to_data_url(path: Path) -> str | None:
    if not path.exists():
        return None
    b64 = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def run_verification_pipeline(
    doc_id: str,
    image_path: Path,
    client: PatramClient,
    mode: PipelineMode = "B4",
    crops_dir: Path | None = None,
    image_url_prefix: str = "/static",
    doc_image_url: str | None = None,
    thresholds: RiskThresholds | None = None,
    execution_mode: Literal["live", "recorded", "synthetic"] = "synthetic",
    visual_verification_available: bool = True,
) -> VerificationResult:
    t0 = time.perf_counter()
    trace: list[str] = []
    inference_calls = 0

    prompt_variant = "alt" if mode == "B1" else "standard"
    doc = client.extract_document(image_path, prompt_variant=prompt_variant)
    inference_calls += 1
    trace.append(f"[1] Initial Patram extraction ({mode}, prompt={prompt_variant}) completed.")

    # B2: Majority voting across 3 full-page calls
    if mode == "B2":
        doc_alt1 = client.extract_document(image_path, prompt_variant="alt")
        doc_alt2 = client.extract_document(image_path, prompt_variant="standard")
        inference_calls += 2
        trace.append("[2] B2 Majority voting: ran 2 additional full-page extractions.")
        for fname, _ in _build_field_list(doc):
            vals = [
                _get_doc_field_value(doc, fname),
                _get_doc_field_value(doc_alt1, fname),
                _get_doc_field_value(doc_alt2, fname),
            ]
            numeric = [float(v) for v in vals if isinstance(v, (int, float))]
            if numeric:
                best = max(set(numeric), key=numeric.count)
                _set_doc_field_value(doc, fname, best)

    initial_snapshot = {fname: _get_doc_field_value(doc, fname) for fname, _ in _build_field_list(doc)}

    # Evaluate constraint graph
    cg_initial = evaluate_constraint_graph(doc)
    if cg_initial.snapshot.violated_constraints:
        trace.append(
            f"[2] Constraint graph detected {len(cg_initial.snapshot.violated_constraints)} violation(s): "
            + "; ".join(cg_initial.snapshot.violated_constraints)
        )
        trace.append(f"[3] Fault localization identified suspect field(s): {', '.join(cg_initial.suspect_fields)}")
    else:
        trace.append("[2] Constraint graph: all arithmetic and cross-field constraints satisfied.")

    counterfactual_map: dict[str, list[CounterfactualReading]] = {}
    retry_counts: dict[str, int] = {}
    field_notes: dict[str, list[str]] = {}
    source_discrepancy_fields: set[str] = set()
    abstained_fields: set[str] = set()

    # B4: Targeted counterfactual re-extraction ONLY on suspect fields
    if mode == "B4" and cg_initial.suspect_fields and visual_verification_available:
        for fname in cg_initial.suspect_fields:
            bbox = doc.field_bboxes.get(fname)

            crop_paths: dict[str, Path] = {}
            if bbox is not None and crops_dir is not None and image_path.exists():
                crop_paths = generate_counterfactual_crops(
                    image_path=image_path,
                    bbox=bbox,
                    out_dir=crops_dir / doc_id,
                    prefix=fname,
                )

            readings: list[CounterfactualReading] = []
            # Original full-page reading
            init_val = initial_snapshot.get(fname)
            readings.append(
                CounterfactualReading(
                    variant="original",
                    raw_text=format_inr(init_val) if isinstance(init_val, (int, float)) else str(init_val),
                    parsed_value=init_val,
                    confidence=0.72,
                    image_url=doc_image_url or f"{image_url_prefix}/docs/{doc_id}.png",
                )
            )

            # Targeted counterfactual re-extractions (cropped, contrast_enhanced, upscaled_2x)
            for variant in ("cropped", "contrast_enhanced", "upscaled_2x"):
                v_path = crop_paths.get(variant, image_path)
                reading = client.reextract_field(v_path, fname, variant=variant)
                inference_calls += 1
                if variant in crop_paths:
                    reading.image_url = f"{image_url_prefix}/crops/{doc_id}/{crop_paths[variant].name}"
                    reading.image_data_url = _to_data_url(crop_paths[variant])
                readings.append(reading)

            counterfactual_map[fname] = readings
            retry_counts[fname] = 1

            # Check consensus across counterfactuals (excluding original)
            cf_vals = [r.parsed_value for r in readings[1:]]
            cf_confs = [r.confidence for r in readings[1:]]
            mean_conf = sum(cf_confs) / len(cf_confs)
            consistent, agreement, consensus_val = compute_visual_consistency(cf_vals)

            notes = field_notes.setdefault(fname, [])
            if consensus_val is None or mean_conf < 0.50:
                abstained_fields.add(fname)
                notes.append(
                    f"Low visual confidence ({mean_conf:.2f}) across counterfactual crops; abstaining for human review."
                )
                trace.append(f"[4] {fname}: low confidence ({mean_conf:.2f}) on counterfactual crops -> ABSTAIN.")
            elif isinstance(init_val, (int, float)) and abs(consensus_val - float(init_val)) > 1.0:
                # Re-extraction found a different value! Check if it resolves the constraint graph.
                _set_doc_field_value(doc, fname, float(consensus_val))
                notes.append(
                    f"Corrected from {format_inr(init_val)} to {format_inr(consensus_val)} "
                    f"(visual agreement {agreement:.0%})."
                )
                trace.append(
                    f"[4] {fname}: counterfactual consensus {format_inr(consensus_val)} "
                    f"differs from initial {format_inr(init_val)} -> CORRECTED."
                )
            else:
                # Counterfactuals confirm the printed value IS what was extracted, yet constraint fails!
                source_discrepancy_fields.add(fname)
                notes.append(
                    f"Counterfactual crops confirm printed value {format_inr(init_val)} "
                    f"(agreement {agreement:.0%}), indicating a genuine error in the source document."
                )
                trace.append(
                    f"[4] {fname}: counterfactual crops confirm printed value {format_inr(init_val)} "
                    "-> SOURCE_DISCREPANCY flagged."
                )

    # Re-evaluate constraint graph after any corrections
    cg_final = evaluate_constraint_graph(doc)
    if mode == "B4" and cg_initial.suspect_fields and not cg_final.snapshot.violated_constraints:
        trace.append("[5] Re-validated constraint graph: all constraints now satisfied.")

    # Mark corrected nodes in the final graph snapshot
    for node in cg_final.snapshot.nodes:
        if node.id in retry_counts and node.id not in source_discrepancy_fields and node.id not in abstained_fields:
            if not cg_final.snapshot.violated_constraints:
                node.status = "corrected"

    # Build evidence-backed field ledger
    fields_out: list[EvidenceBackedField] = []
    max_risk = 0.0
    for fname, label in _build_field_list(doc):
        init_val = initial_snapshot.get(fname)
        final_val = _get_doc_field_value(doc, fname)
        was_corrected = (
            isinstance(init_val, (int, float))
            and isinstance(final_val, (int, float))
            and abs(float(init_val) - float(final_val)) > 1e-6
        )

        in_violated_final = fname in cg_final.snapshot.suspect_fields or any(
            (e.source == fname or e.target == fname) and not e.satisfied for e in cg_final.snapshot.edges
        )
        arithmetic_ok = not in_violated_final
        cross_field_ok = arithmetic_ok

        readings = counterfactual_map.get(fname, [])
        if not visual_verification_available:
            vis_agree = 0.75
            vis_ok = False
        elif readings:
            _, vis_agree, _ = compute_visual_consistency([r.parsed_value for r in readings[1:]])
            vis_ok = vis_agree >= 0.6 and fname not in abstained_fields
        else:
            vis_agree = 1.0 if arithmetic_ok else 0.75
            vis_ok = True

        # In B0/B1/B2, pipeline accepts without running verification checks
        if mode in ("B0", "B1", "B2"):
            status = FieldStatus.UNVERIFIED
            risk = 0.50
            checks = FieldChecks(arithmetic=None, visual_consistency=None, cross_field=None)
        else:
            risk = compute_field_risk(
                arithmetic_ok=arithmetic_ok,
                visual_agreement=vis_agree,
                cross_field_ok=cross_field_ok,
                was_corrected=was_corrected,
                missing_value=(final_val is None or fname in abstained_fields),
            )
            checks = FieldChecks(
                arithmetic=arithmetic_ok,
                visual_consistency=vis_ok,
                cross_field=cross_field_ok,
            )
            if fname in abstained_fields:
                status = FieldStatus.ABSTAINED
            elif fname in source_discrepancy_fields:
                status = FieldStatus.SOURCE_DISCREPANCY
            elif was_corrected:
                status = FieldStatus.CORRECTED
            elif not arithmetic_ok:
                status = FieldStatus.ABSTAINED
            else:
                status = FieldStatus.ACCEPTED

        max_risk = max(max_risk, risk)
        bbox = doc.field_bboxes.get(fname)
        is_currency = not fname.endswith("_quantity")

        def _fmt_val(v: Any, field_key: str) -> str:
            if v is None:
                return "Unreadable" if field_key in abstained_fields else "Not available"
            if isinstance(v, (int, float)):
                return format_inr(v, include_symbol=is_currency)
            return str(v)

        fields_out.append(
            EvidenceBackedField(
                field=fname,
                label=label,
                initial_value=init_val,
                verified_value=final_val,
                display_initial=_fmt_val(init_val, fname),
                display_verified=_fmt_val(final_val, fname),
                status=status,
                checks=checks,
                evidence=BoundingBox(page=1, bbox=bbox) if bbox else None,
                risk_score=risk,
                retry_count=retry_counts.get(fname, 0),
                counterfactuals=readings,
                notes=field_notes.get(fname, []),
            )
        )

    if mode in ("B0", "B1", "B2"):
        decision = VerificationDecision.ACCEPT
        overall_risk = 0.10
    else:
        overall_risk = round(max_risk, 3)
        decision = decide_action(overall_risk, thresholds=thresholds)
        if source_discrepancy_fields or abstained_fields or cg_final.snapshot.violated_constraints:
            decision = VerificationDecision.ABSTAIN

    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return VerificationResult(
        doc_id=doc_id,
        doc_type=doc.doc_type,
        mode=mode,
        execution_mode=execution_mode,
        decision=decision,
        overall_risk=overall_risk,
        inference_calls=inference_calls,
        latency_ms=latency_ms,
        image_url=doc_image_url or f"{image_url_prefix}/docs/{doc_id}.png",
        fields=fields_out,
        constraint_graph=cg_final.snapshot,
        trace=trace,
    )
