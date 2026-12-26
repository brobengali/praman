from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Literal

from pramaan.decision.selective import (
    CalibrationConfig,
    SelectiveFeatureConfig,
    compute_crop_sharpness_risk,
    compute_field_risk,
    compute_format_plausibility_risk,
    make_selective_decision,
)
from pramaan.extraction.schema import (
    CorrectionEvent,
    DocumentExtraction,
    DocumentVerificationResult,
    Evidence,
    EvidenceField,
    FieldChecks,
    FieldStatus,
    LineItem,
    RetryEvent,
    SelectiveDecisionLabel,
)
from pramaan.inference.patram_client import PatramClient
from pramaan.retry.targeted import run_targeted_retry
from pramaan.verification.constraints import ConstraintGraph
from pramaan.verification.rules import RuleEngine

AblationMode = Literal["B0", "B1", "B2", "B3", "B4"]
TRACKED_FIELDS = ("gstin", "issue_date", "subtotal", "tax_amount", "discount", "total")


def _doc_from_payload(record: dict[str, Any], payload: dict[str, Any], raw_output: str, is_mock: bool) -> DocumentExtraction:
    return DocumentExtraction(
        doc_id=record["doc_id"],
        doc_type=record["doc_type"],
        vendor_name=payload.get("vendor_name"),
        gstin=payload.get("gstin"),
        document_number=payload.get("document_number"),
        issue_date=payload.get("issue_date"),
        due_date=payload.get("due_date"),
        currency=payload.get("currency", "INR"),
        line_items=[LineItem(**it) for it in payload.get("line_items", [])],
        subtotal=payload.get("subtotal"),
        tax_rate=payload.get("tax_rate", 0.18),
        tax_amount=payload.get("tax_amount"),
        discount=payload.get("discount", 0.0),
        total=payload.get("total"),
        field_bboxes={k: tuple(v) for k, v in record.get("field_bboxes", {}).items()},  # type: ignore[misc]
        model_abstained_fields=payload.get("model_abstained_fields", []),
        field_confidences=payload.get("field_confidences", {}),
        raw_output=raw_output,
        is_mock=is_mock,
    )


def run_single_document(
    record: dict[str, Any],
    client: PatramClient,
    mode: AblationMode,
    rule_engine: RuleEngine,
    constraint_graph: ConstraintGraph,
    cal_cfg: CalibrationConfig,
    crops_dir: Path,
    feat_cfg: SelectiveFeatureConfig | None = None,
) -> DocumentVerificationResult:
    fcfg = feat_cfg or SelectiveFeatureConfig(
        sharp_threshold=250.0,
        max_sharpness_risk=0.35,
        high_value_threshold=1_000_000.0,
        high_value_risk=0.12,
    )
    t0 = time.perf_counter()
    img_path = Path(record["image_path"])
    prompt_variant = "vanilla" if mode == "B0" else "improved"
    prompt = (
        "Extract invoice/PO JSON with keys: vendor_name, gstin, document_number, issue_date, due_date, "
        "line_items, subtotal, tax_rate, tax_amount, discount, total."
    )
    if prompt_variant == "improved":
        prompt += " Parse Indian comma formatting (1,41,600) accurately and verify arithmetic."

    resp = client.predict(
        image_path=img_path,
        prompt=prompt,
        doc_id=record["doc_id"],
        prompt_variant=prompt_variant,
    )
    patram_calls = 1
    payload = resp.parsed_json or {}
    doc = _doc_from_payload(record, payload, resp.raw_output, resp.is_mock)

    initial_vals = {f: getattr(doc, f) for f in TRACKED_FIELDS}
    checks_map = rule_engine.evaluate_document(doc)
    cg = constraint_graph.analyze(doc)

    retry_counts: dict[str, int] = {f: 0 for f in TRACKED_FIELDS}
    notes_map: dict[str, list[str]] = {f: [] for f in TRACKED_FIELDS}
    source_discrepancy_fields: set[str] = set()
    abstained_fields: set[str] = set(doc.model_abstained_fields)

    retry_events: list[RetryEvent] = []

    # B4: Targeted single retry for suspicious/implicated or low-confidence/abstained fields
    if mode == "B4":
        candidates = set(cg.implicated_fields) | abstained_fields
        for fname in TRACKED_FIELDS:
            if not checks_map[fname].all_passed or doc.field_confidences.get(fname, 1.0) < 0.80:
                if fname in cg.implicated_fields or fname in abstained_fields or fname in ("subtotal", "tax_amount", "total"):
                    if not checks_map[fname].all_passed or fname in abstained_fields:
                        candidates.add(fname)

        pending_retries: list[tuple[str, str, Any]] = []
        for fname in sorted(candidates):
            if retry_counts[fname] >= 1:
                continue
            if fname in abstained_fields:
                reason = "model_abstained"
            elif fname in cg.implicated_fields:
                reason = "cross_field_conflict"
            elif not checks_map[fname].all_passed:
                reason = "hard_rule_soft_warn"
            else:
                reason = "low_confidence"

            new_val, new_conf, ret_abstain = run_targeted_retry(client, doc, img_path, fname, crops_dir)
            patram_calls += 1
            retry_counts[fname] = 1
            prev_val = getattr(doc, fname)
            value_changed = False

            if ret_abstain or new_val is None:
                abstained_fields.add(fname)
                notes_map[fname].append("Targeted region re-read abstained (occluded/unreadable).")
            else:
                doc.field_confidences[fname] = new_conf
                if fname in abstained_fields and new_val is not None:
                    abstained_fields.discard(fname)
                    doc.model_abstained_fields = [x for x in doc.model_abstained_fields if x != fname]

                if prev_val != new_val:
                    setattr(doc, fname, new_val)
                    value_changed = True
                    notes_map[fname].append(f"Targeted retry updated {prev_val} -> {new_val}.")
                else:
                    if not checks_map[fname].all_passed:
                        source_discrepancy_fields.add(fname)
                        notes_map[fname].append(
                            "Targeted retry confirmed printed value; discrepancy is in the source document."
                        )
            pending_retries.append((fname, reason, value_changed))

        # Re-evaluate rules and constraint graph after retry
        checks_map = rule_engine.evaluate_document(doc)
        cg = constraint_graph.analyze(doc)

        for fname, reason, value_changed in pending_retries:
            resolved = bool(value_changed and checks_map[fname].all_passed)
            ev = RetryEvent(
                field=fname,
                retry_triggered=True,
                retry_trigger_reason=reason,  # type: ignore[arg-type]
                retry_resolved=resolved,
                retry_calls=1,
            )
            retry_events.append(ev)
            with client.raw_log_path.open("a", encoding="utf-8") as lf:
                lf.write(
                    json.dumps(
                        {
                            "doc_id": doc.doc_id,
                            "mode": mode,
                            "field": fname,
                            "retry_triggered": True,
                            "retry_trigger_reason": reason,
                            "retry_resolved": resolved,
                            "retry_calls": 1,
                        }
                    )
                    + "\n"
                )

    fields_out: list[EvidenceField] = []
    correction_events: list[CorrectionEvent] = []
    max_risk = 0.0
    doc_decision = SelectiveDecisionLabel.ACCEPT

    for fname in TRACKED_FIELDS:
        init_v = initial_vals[fname]
        ver_v = getattr(doc, fname)
        fc = checks_map[fname]
        conf = doc.field_confidences.get(fname, 0.95)
        is_abstained = fname in abstained_fields

        if mode in ("B0", "B1"):
            # Vanilla/Improved baselines accept everything blindly
            decision = SelectiveDecisionLabel.ACCEPT
            status = FieldStatus.ACCEPTED
            risk = 0.10
            fc_out = FieldChecks()
        elif mode == "B2":
            # Hard rules only: pass -> ACCEPT, fail -> REVIEW (or ABSTAIN if missing)
            risk = compute_field_risk(fc, model_confidence=conf, model_abstained=is_abstained)
            if is_abstained or not fc.required_present:
                decision = SelectiveDecisionLabel.ABSTAIN
                status = FieldStatus.ABSTAINED
            elif not fc.all_passed:
                decision = SelectiveDecisionLabel.REVIEW
                status = FieldStatus.REVIEW
            else:
                decision = SelectiveDecisionLabel.ACCEPT
                status = FieldStatus.ACCEPTED
            fc_out = fc
        else:
            # B3 & B4: Hard rules + calibrated selective decision with independent visual/format signals
            sharp_risk = compute_crop_sharpness_risk(
                img_path,
                doc.field_bboxes.get(fname),
                sharp_threshold=fcfg.sharp_threshold,
                max_risk=fcfg.max_sharpness_risk,
            )
            fmt_risk = compute_format_plausibility_risk(
                fname,
                ver_v,
                high_value_threshold=fcfg.high_value_threshold,
                high_value_risk=fcfg.high_value_risk,
            )
            risk = compute_field_risk(
                fc,
                model_confidence=conf,
                model_abstained=is_abstained,
                crop_sharpness_risk=sharp_risk,
                format_plausibility_risk=fmt_risk,
            )
            decision = make_selective_decision(fc, risk, model_abstained=is_abstained, cfg=cal_cfg)
            fc_out = fc
            if fname in source_discrepancy_fields:
                decision = SelectiveDecisionLabel.REVIEW
                status = FieldStatus.SOURCE_DISCREPANCY
            elif decision == SelectiveDecisionLabel.ABSTAIN:
                status = FieldStatus.ABSTAINED
            elif decision == SelectiveDecisionLabel.REVIEW:
                status = FieldStatus.REVIEW
            elif init_v != ver_v and fc.all_passed:
                status = FieldStatus.CORRECTED
                ce = CorrectionEvent(
                    field=fname,
                    before_value=init_v,
                    after_value=ver_v,
                    correction_source="targeted_retry" if retry_counts[fname] > 0 else "other",
                )
                correction_events.append(ce)
                with client.raw_log_path.open("a", encoding="utf-8") as lf:
                    lf.write(
                        json.dumps(
                            {
                                "doc_id": doc.doc_id,
                                "mode": mode,
                                "field": fname,
                                "before_value": init_v,
                                "after_value": ver_v,
                                "correction_source": ce.correction_source,
                            }
                        )
                        + "\n"
                    )
            else:
                status = FieldStatus.ACCEPTED

        max_risk = max(max_risk, risk)
        if decision == SelectiveDecisionLabel.ABSTAIN:
            doc_decision = SelectiveDecisionLabel.ABSTAIN
        elif decision == SelectiveDecisionLabel.REVIEW and doc_decision != SelectiveDecisionLabel.ABSTAIN:
            doc_decision = SelectiveDecisionLabel.REVIEW

        bbox = doc.field_bboxes.get(fname)
        ev = Evidence(
            page=1,
            bbox=bbox,
            bbox_note=None if bbox else "Bounding box unavailable from VLM output.",
        )

        fields_out.append(
            EvidenceField(
                field=fname,
                initial_value=init_v,
                verified_value=ver_v,
                status=status,
                decision=decision,
                risk_score=risk,
                checks=fc_out,
                evidence=ev,
                retry_count=retry_counts[fname],
                notes=notes_map[fname],
            )
        )

    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return DocumentVerificationResult(
        doc_id=doc.doc_id,
        doc_type=doc.doc_type,
        split=record["split"],
        mode=mode,
        is_mock=resp.is_mock,
        document_decision=doc_decision,
        overall_risk=round(max_risk, 4),
        patram_calls=patram_calls,
        latency_ms=latency_ms,
        fields=fields_out,
        violated_constraints=cg.violated_constraints if mode not in ("B0", "B1") else [],
        implicated_fields=cg.implicated_fields if mode not in ("B0", "B1") else [],
        retry_events=retry_events,
        correction_events=correction_events,
    )
