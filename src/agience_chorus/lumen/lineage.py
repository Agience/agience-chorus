"""Derivation versus coincidence for each pair of cited artifacts.

Two artifacts that rank together for a query are either connected or not. They are inside the
cone when a recorded path joins them: one is a version of the other (same root), both come from
the same source (same root), or one holds the other (its collection is a cited artifact, and so
are its other members). They are outside the cone when no recorded path joins them: the match is
a coincidence, or a common cause the record does not hold.

The edges are the ones the evidence already carries (`id`, `root_id`, `collection_id`), so the
cone is the one in memory and nothing is fetched. Each artifact joins its root, and its
collection when that collection is itself in the evidence, in one union-find; a pair is then one
membership test. A collection that is not cited is the space the artifacts sit in, such as the
workspace every workspace artifact names, and joins nothing: sitting in one place is not a path.
The label is a field beside the ranking and never reorders it.
"""
from __future__ import annotations

from typing import Dict, Iterable, List

INSIDE = "inside"
OUTSIDE = "outside"

#: The evidence fields that name an edge of the cone. A `collection_id` edge counts only when the
#: collection is itself cited.
EDGE_FIELDS = ("root_id", "collection_id")


class _Joins:
    def __init__(self) -> None:
        self._up: Dict[str, str] = {}

    def find(self, x: str) -> str:
        root = self._up.setdefault(x, x)
        while self._up[root] != root:
            root = self._up[root]
        while self._up[x] != root:
            self._up[x], x = root, self._up[x]
        return root

    def join(self, a: str, b: str) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self._up[ra] = rb


def pair_labels(evidence: Iterable[dict]) -> List[dict]:
    """`{a, b, label}` for each pair of evidence ids, in rank order: `inside` when a recorded
    path joins them, `outside` when none does. Evidence with no id is skipped."""
    items = [e for e in evidence if e.get("id")]
    cited = {str(e["id"]) for e in items}
    joins = _Joins()
    for e in items:
        node = "a:" + str(e["id"])
        joins.find(node)
        for field in EDGE_FIELDS:
            other = e.get(field)
            if field == "collection_id" and str(other) not in cited:
                continue
            if other:
                joins.join(node, "a:" + str(other))
    out: List[dict] = []
    for i, a in enumerate(items):
        ra = joins.find("a:" + str(a["id"]))
        for b in items[i + 1:]:
            same = ra == joins.find("a:" + str(b["id"]))
            out.append({"a": str(a["id"]), "b": str(b["id"]),
                        "label": INSIDE if same else OUTSIDE})
    return out
