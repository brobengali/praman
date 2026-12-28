from __future__ import annotations

from dataclasses import dataclass
import networkx as nx

from .schemas import (
    ConstraintEdge,
    ConstraintGraphSnapshot,
    ConstraintNode,
    ExtractedDocument,
)


@dataclass
class ConstraintCheckOutcome:
    snapshot: ConstraintGraphSnapshot
    suspect_fields: list[str]
    expected_values: dict[str, float]
    residuals: dict[str, float]


def evaluate_constraint_graph(
    doc: ExtractedDocument,
    tolerance: float = 1.0,
) -> ConstraintCheckOutcome:
    """Build a NetworkX constraint graph for an extracted document and localize violations."""
    G = nx.DiGraph()

    # Add field nodes
    G.add_node("subtotal", label="Subtotal", value=doc.subtotal)
    G.add_node("gst_amount", label="GST", value=doc.gst_amount)
    G.add_node("discount", label="Discount", value=doc.discount)
    G.add_node("invoice_total", label="Total", value=doc.total)

    for idx, item in enumerate(doc.line_items):
        q_key = f"line_{idx}_quantity"
        p_key = f"line_{idx}_unit_price"
        t_key = f"line_{idx}_total"
        G.add_node(q_key, label=f"Item {idx + 1} Qty", value=item.quantity)
        G.add_node(p_key, label=f"Item {idx + 1} Unit Price", value=item.unit_price)
        G.add_node(t_key, label=f"Item {idx + 1} Total", value=item.line_total)

    edges: list[ConstraintEdge] = []
    violated_constraints: list[str] = []
    node_violation_votes: dict[str, int] = {n: 0 for n in G.nodes}
    node_satisfaction_votes: dict[str, int] = {n: 0 for n in G.nodes}
    expected_values: dict[str, float] = {}
    residuals: dict[str, float] = {}

    # 1. Line-item product constraints: Q_i * P_i = T_i
    for idx, item in enumerate(doc.line_items):
        q_key = f"line_{idx}_quantity"
        p_key = f"line_{idx}_unit_price"
        t_key = f"line_{idx}_total"
        expected_line = round(item.quantity * item.unit_price, 2)
        res = abs(item.line_total - expected_line)
        sat = res <= tolerance
        rel_name = f"Q_{idx+1} × P_{idx+1} = Line_{idx+1}"
        for src in (q_key, p_key):
            G.add_edge(src, t_key, relation=rel_name, satisfied=sat, residual=res)
            edges.append(
                ConstraintEdge(
                    source=src,
                    target=t_key,
                    relation=rel_name,
                    satisfied=sat,
                    residual=round(res, 2),
                )
            )
        if not sat:
            violated_constraints.append(rel_name)
            residuals[t_key] = round(res, 2)
            expected_values[t_key] = expected_line
            node_violation_votes[t_key] += 1
            node_violation_votes[q_key] += 1
            node_violation_votes[p_key] += 1
        else:
            node_satisfaction_votes[t_key] += 1
            node_satisfaction_votes[q_key] += 1
            node_satisfaction_votes[p_key] += 1

    # 2. Subtotal sum constraint: sum(T_i) = Subtotal
    if doc.line_items:
        expected_sub = round(sum(it.line_total for it in doc.line_items), 2)
        if doc.subtotal is None:
            res_sub = expected_sub
            sat_sub = False
        else:
            res_sub = abs(doc.subtotal - expected_sub)
            sat_sub = res_sub <= tolerance
        rel_sub = "Σ Line_i = Subtotal"
        for idx in range(len(doc.line_items)):
            t_key = f"line_{idx}_total"
            G.add_edge(t_key, "subtotal", relation=rel_sub, satisfied=sat_sub, residual=res_sub)
            edges.append(
                ConstraintEdge(
                    source=t_key,
                    target="subtotal",
                    relation=rel_sub,
                    satisfied=sat_sub,
                    residual=round(res_sub, 2),
                )
            )
        if not sat_sub:
            violated_constraints.append(rel_sub)
            residuals["subtotal"] = round(res_sub, 2)
            expected_values["subtotal"] = expected_sub
            node_violation_votes["subtotal"] += 1
            for idx in range(len(doc.line_items)):
                node_violation_votes[f"line_{idx}_total"] += 1
        else:
            node_satisfaction_votes["subtotal"] += 1
            for idx in range(len(doc.line_items)):
                node_satisfaction_votes[f"line_{idx}_total"] += 1

    # 3. GST consistency constraint: Subtotal * tax_rate = GST
    if doc.tax_rate > 0:
        if doc.subtotal is None or doc.gst_amount is None:
            expected_gst = round((doc.subtotal or 0.0) * doc.tax_rate, 2)
            res_gst = expected_gst
            sat_gst = False
        else:
            expected_gst = round(doc.subtotal * doc.tax_rate, 2)
            res_gst = abs(doc.gst_amount - expected_gst)
            sat_gst = res_gst <= max(tolerance, 0.01 * doc.subtotal)
        rel_gst = f"Subtotal × {int(round(doc.tax_rate * 100))}% = GST"
        G.add_edge("subtotal", "gst_amount", relation=rel_gst, satisfied=sat_gst, residual=res_gst)
        edges.append(
            ConstraintEdge(
                source="subtotal",
                target="gst_amount",
                relation=rel_gst,
                satisfied=sat_gst,
                residual=round(res_gst, 2),
            )
        )
        if not sat_gst:
            violated_constraints.append(rel_gst)
            residuals["gst_amount"] = round(res_gst, 2)
            expected_values["gst_amount"] = expected_gst
            node_violation_votes["gst_amount"] += 1
            node_violation_votes["subtotal"] += 1
        else:
            node_satisfaction_votes["gst_amount"] += 1
            node_satisfaction_votes["subtotal"] += 1

    # 4. Grand total constraint: Subtotal + GST - Discount = Total
    disc = doc.discount or 0.0
    if doc.subtotal is None or doc.gst_amount is None or doc.total is None:
        expected_total = round((doc.subtotal or 0.0) + (doc.gst_amount or 0.0) - disc, 2)
        res_total = expected_total
        sat_total = False
    else:
        expected_total = round(doc.subtotal + doc.gst_amount - disc, 2)
        res_total = abs(doc.total - expected_total)
        sat_total = res_total <= tolerance
    rel_total = "Subtotal + GST - Discount = Total"
    for src in ("subtotal", "gst_amount", "discount"):
        G.add_edge(src, "invoice_total", relation=rel_total, satisfied=sat_total, residual=res_total)
        edges.append(
            ConstraintEdge(
                source=src,
                target="invoice_total",
                relation=rel_total,
                satisfied=sat_total,
                residual=round(res_total, 2),
            )
        )
    if not sat_total:
        violated_constraints.append(rel_total)
        residuals["invoice_total"] = round(res_total, 2)
        expected_values["invoice_total"] = expected_total
        node_violation_votes["invoice_total"] += 1
        node_violation_votes["subtotal"] += 1
        node_violation_votes["gst_amount"] += 1
    else:
        node_satisfaction_votes["invoice_total"] += 1
        node_satisfaction_votes["subtotal"] += 1
        node_satisfaction_votes["gst_amount"] += 1

    # Fault localization: nodes with violations that are NOT corroborated by satisfied constraints
    suspect_fields: list[str] = []
    for node_id in G.nodes:
        v_votes = node_violation_votes[node_id]
        s_votes = node_satisfaction_votes[node_id]
        if v_votes > 0 and s_votes == 0:
            suspect_fields.append(node_id)

    # Fallback if all involved nodes also participate in satisfied constraints
    if not suspect_fields and violated_constraints:
        ranked = sorted(
            [n for n in G.nodes if node_violation_votes[n] > 0],
            key=lambda n: (node_violation_votes[n] - node_satisfaction_votes[n], node_violation_votes[n]),
            reverse=True,
        )
        if ranked:
            suspect_fields = [ranked[0]]

    nodes = []
    for node_id, data in G.nodes(data=True):
        if node_id in suspect_fields:
            status = "suspect"
        elif node_violation_votes[node_id] > 0:
            status = "violated"
        else:
            status = "valid"
        nodes.append(
            ConstraintNode(
                id=node_id,
                label=data["label"],
                value=data["value"],
                status=status,
            )
        )

    snapshot = ConstraintGraphSnapshot(
        nodes=nodes,
        edges=edges,
        violated_constraints=violated_constraints,
        suspect_fields=suspect_fields,
    )
    return ConstraintCheckOutcome(
        snapshot=snapshot,
        suspect_fields=suspect_fields,
        expected_values=expected_values,
        residuals=residuals,
    )
