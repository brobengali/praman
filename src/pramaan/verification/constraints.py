from __future__ import annotations

from dataclasses import dataclass
import networkx as nx

from pramaan.extraction.schema import DocumentExtraction


@dataclass
class ConstraintResult:
    violated_constraints: list[str]
    implicated_fields: list[str]


class ConstraintGraph:
    """NetworkX dependency graph for arithmetic and logical document constraints."""

    def __init__(self, tolerance: float = 1.0) -> None:
        self.tolerance = tolerance

    def analyze(self, doc: DocumentExtraction) -> ConstraintResult:
        g = nx.DiGraph()
        for node in ("subtotal", "tax_amount", "discount", "total"):
            g.add_node(node)

        violations: list[str] = []
        fail_votes: dict[str, int] = {n: 0 for n in g.nodes}
        pass_votes: dict[str, int] = {n: 0 for n in g.nodes}

        # 1. Line items -> Subtotal
        if doc.line_items and doc.subtotal is not None:
            line_sum = sum((it.line_total or 0.0) for it in doc.line_items)
            ok_sub = abs(doc.subtotal - line_sum) <= self.tolerance
            for i, it in enumerate(doc.line_items):
                ln = f"line_{i}_total"
                g.add_edge(ln, "subtotal", relation="sum(line_total)=subtotal", satisfied=ok_sub)
            if ok_sub:
                pass_votes["subtotal"] += 1
            else:
                violations.append("sum(line_total) = subtotal")
                fail_votes["subtotal"] += 1

        # 2. Subtotal * tax_rate = tax_amount
        if doc.subtotal is not None and doc.tax_amount is not None and doc.tax_rate is not None:
            exp_tax = doc.subtotal * doc.tax_rate
            ok_tax = abs(doc.tax_amount - exp_tax) <= max(self.tolerance, 0.015 * doc.subtotal)
            g.add_edge("subtotal", "tax_amount", relation="subtotal*tax_rate=tax_amount", satisfied=ok_tax)
            if ok_tax:
                pass_votes["subtotal"] += 1
                pass_votes["tax_amount"] += 1
            else:
                violations.append("subtotal * tax_rate = tax_amount")
                fail_votes["subtotal"] += 1
                fail_votes["tax_amount"] += 1

        # 3. Subtotal + tax_amount - discount = total
        if (
            doc.subtotal is not None
            and doc.tax_amount is not None
            and doc.discount is not None
            and doc.total is not None
        ):
            exp_total = doc.subtotal + doc.tax_amount - doc.discount
            ok_tot = abs(doc.total - exp_total) <= self.tolerance
            for src in ("subtotal", "tax_amount", "discount"):
                g.add_edge(src, "total", relation="subtotal+tax-discount=total", satisfied=ok_tot)
            if ok_tot:
                pass_votes["subtotal"] += 1
                pass_votes["tax_amount"] += 1
                pass_votes["total"] += 1
            else:
                violations.append("subtotal + tax - discount = total")
                fail_votes["subtotal"] += 1
                fail_votes["tax_amount"] += 1
                fail_votes["total"] += 1

        # Fault localization: prefer nodes with fail_votes > 0 and pass_votes == 0
        implicated = [n for n in g.nodes if fail_votes.get(n, 0) > 0 and pass_votes.get(n, 0) == 0]
        if not implicated and violations:
            ranked = sorted(
                [n for n in g.nodes if fail_votes.get(n, 0) > 0],
                key=lambda n: (fail_votes.get(n, 0) - pass_votes.get(n, 0), fail_votes.get(n, 0)),
                reverse=True,
            )
            if ranked:
                implicated = [ranked[0]]

        return ConstraintResult(violated_constraints=violations, implicated_fields=implicated)
