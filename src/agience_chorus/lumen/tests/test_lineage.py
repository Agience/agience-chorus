"""The inside/outside label for each pair of cited artifacts, against a hand-labelled sample."""
from __future__ import annotations

from agience_chorus.lumen.lineage import INSIDE, OUTSIDE, pair_labels

# Two versions of one document, the document itself, a folder, two artifacts it holds, and one
# artifact with no recorded path to any of them.
SAMPLE = [
    {"id": "v1", "root_id": "doc"},
    {"id": "v2", "root_id": "doc"},
    {"id": "doc"},
    {"id": "folder"},
    {"id": "note", "collection_id": "folder"},
    {"id": "memo", "collection_id": "folder"},
    {"id": "lone"},
]

# The hand labels: a version pair, a version and its root, containment and a shared collection
# are inside; everything across the two groups, and everything with `lone`, is outside.
_DOC = {"v1", "v2", "doc"}
_FOLDER = {"folder", "note", "memo"}
HAND = {
    frozenset((a["id"], b["id"])): (
        INSIDE if {a["id"], b["id"]} <= _DOC or {a["id"], b["id"]} <= _FOLDER else OUTSIDE)
    for i, a in enumerate(SAMPLE) for b in SAMPLE[i + 1:]
}


def test_labels_match_the_hand_labels():
    got = {frozenset((p["a"], p["b"])): p["label"] for p in pair_labels(SAMPLE)}
    assert got == HAND
    assert HAND[frozenset(("v1", "v2"))] == INSIDE
    assert HAND[frozenset(("note", "folder"))] == INSIDE
    assert HAND[frozenset(("v1", "note"))] == OUTSIDE


def test_one_label_per_pair_in_rank_order():
    pairs = pair_labels(SAMPLE)
    n = len(SAMPLE)
    assert len(pairs) == n * (n - 1) // 2
    ids = [e["id"] for e in SAMPLE]
    assert [(p["a"], p["b"]) for p in pairs] == [
        (ids[i], ids[j]) for i in range(n) for j in range(i + 1, n)]


def test_a_recorded_bridge_joins_two_groups():
    # One version of the document is filed in the folder: its root and its collection meet.
    bridged = SAMPLE + [{"id": "v3", "root_id": "doc", "collection_id": "folder"}]
    got = {frozenset((p["a"], p["b"])): p["label"] for p in pair_labels(bridged)}
    assert got[frozenset(("v1", "memo"))] == INSIDE
    assert got[frozenset(("lone", "v3"))] == OUTSIDE


def test_a_long_chain_compresses_and_stays_joined():
    chain = [{"id": f"n{i}", "root_id": f"n{i + 1}"} for i in range(200)] + [{"id": "n200"}]
    pairs = pair_labels(chain)
    assert {p["label"] for p in pairs} == {INSIDE}


def test_unrelated_artifacts_in_one_workspace_are_outside():
    # Each recall hit is its own root and names the workspace it sits in, which is not cited.
    seeds = [{"id": f"s{i}", "root_id": f"s{i}", "collection_id": "ws"} for i in range(6)]
    assert {p["label"] for p in pair_labels(seeds)} == {OUTSIDE}
    # A version and a cited holder in the same workspace still join.
    linked = seeds + [{"id": "s0v2", "root_id": "s0", "collection_id": "ws"},
                      {"id": "box", "root_id": "box", "collection_id": "ws"},
                      {"id": "kept", "root_id": "kept", "collection_id": "box"}]
    got = {frozenset((p["a"], p["b"])): p["label"] for p in pair_labels(linked)}
    assert got[frozenset(("s0", "s0v2"))] == INSIDE
    assert got[frozenset(("box", "kept"))] == INSIDE
    assert got[frozenset(("s1", "s2"))] == OUTSIDE
    assert got[frozenset(("s1", "kept"))] == OUTSIDE


def test_evidence_without_an_id_is_skipped():
    assert pair_labels([{"title": "no id"}, {"id": "a"}]) == []
    assert pair_labels([]) == []
