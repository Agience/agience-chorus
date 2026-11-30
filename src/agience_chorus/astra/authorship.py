"""Authorship record for a document: where each span of its text came from (FR-044).

The record is kept per span. Every write to the text is diffed against the text before it; the characters the
write inserted take the write's origin, and every other character keeps its own. So an AI rewrite of typed text
makes that text operator, and a typed fix inside an AI span leaves the rest of the span operator.

An origin is one of:

- ``{"kind": "typed"}``: typed in the app by the author;
- ``{"kind": "pasted", "source": {...}}``: pasted, with where it came from (``{"artifact": id}``, ``{"url": u}`` or
  ``{"app": name}``; text typed elsewhere and pasted in is pasted from an outside app, never typed);
- ``{"kind": "operator", "operator": ..., "model": ..., "prompt": ...}``: written or changed by an operator;
- ``{"kind": "unrecorded"}``: text that was in the document before its record began.

A record is ``{"origins": [origin, ...], "spans": [[start, end, i], ...]}``: the spans cover the text end to end, in
order, and ``i`` indexes ``origins``. Adjacent spans of one origin are merged.

The claim check proves only what the record shows. It cannot rule out AI output retyped by hand, and every result
says so.
"""

from __future__ import annotations

import difflib
import hashlib
from typing import Callable, Iterable

TYPED = {"kind": "typed"}
UNRECORDED = {"kind": "unrecorded"}
KINDS = ("typed", "pasted", "operator", "unrecorded")

CLAIM = "original-human-content-no-ai"
LIMIT = ("This check proves only what the record shows, and the record covers only what happened inside Agience. "
         "It cannot rule out AI output retyped by hand.")
#: The IPTC digital source type C2PA uses for content made by a trained model.
AI_SOURCE_TYPE = "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"


def origin_of(write: dict) -> dict:
    """The origin a write carries: an operator write is operator, a write by the author is typed."""
    if write.get("operator"):
        return {"kind": "operator", "operator": write["operator"], "model": write.get("model"),
                "prompt": write.get("prompt")}
    return TYPED


#: Claims that mark a delegation as carried by an agent, a job or a workflow step rather than the person.
AGENT_CLAIMS = ("job_grant", "job_reach", "reach_actions", "reach_by", "parent", "artifact", "hop")


def origin_from_claims(claims: dict | None, *, grant_key: bool = False, declared: dict | None = None) -> dict:
    """The origin of a write, from the verified credential that made it.

    A write is typed only when it comes on a person's own delegation with no agent marker and the caller did
    not declare an operator. A grant key, an agent marker or a declared operator makes it operator; a caller can
    only move a write towards operator, never away from it. No claims at all is operator too, so a write whose
    maker is unknown never counts as typed."""
    claims = claims or {}
    marker = next((k for k in AGENT_CLAIMS if claims.get(k)), None)
    if declared and declared.get("operator"):
        return origin_of(declared)
    if grant_key or marker or not claims.get("sub"):
        who = claims.get("parent") or claims.get("artifact") or claims.get("job_grant") or             ("grant-key" if grant_key else marker or "unknown")
        return {"kind": "operator", "operator": str(who), "model": None, "prompt": None}
    return TYPED


def _per_char(record: dict | None, length: int) -> list[dict]:
    if not record:
        return [UNRECORDED] * length
    origins = record["origins"]
    out: list[dict] = []
    for start, end, i in record["spans"]:
        out.extend([origins[i]] * (end - start))
    if len(out) != length:
        raise ValueError(f"the record covers {len(out)} characters, the text has {length}")
    return out


def _record(chars: Iterable[dict]) -> dict:
    origins: list[dict] = []
    spans: list[list[int]] = []
    pos = 0
    for o in chars:
        try:
            i = origins.index(o)
        except ValueError:
            origins.append(o)
            i = len(origins) - 1
        if spans and spans[-1][2] == i and spans[-1][1] == pos:
            spans[-1][1] = pos + 1
        else:
            spans.append([pos, pos + 1, i])
        pos += 1
    used = sorted({s[2] for s in spans})
    remap = {old: new for new, old in enumerate(used)}
    return {"origins": [origins[i] for i in used], "spans": [[a, b, remap[i]] for a, b, i in spans]}


def apply_write(record: dict | None, old: str, new: str, origin: dict,
                pastes: Iterable[tuple[int, int, dict]] = ()) -> dict:
    """The record after a write turned ``old`` into ``new``.

    Characters the write inserted take ``origin``. ``pastes`` are ``(start, end, source)`` ranges in ``new`` that
    the editor saw pasted; inserted characters inside one take a pasted origin with that source instead, unless the
    write is an operator's.
    """
    before = _per_char(record, len(old))
    after: list[dict] = []
    inserted: set[int] = set()
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, old, new, autojunk=False).get_opcodes():
        if tag == "equal":
            after.extend(before[i1:i2])
        elif tag in ("insert", "replace"):
            inserted.update(range(len(after), len(after) + j2 - j1))
            after.extend([origin] * (j2 - j1))
    if origin.get("kind") != "operator":
        for start, end, source in pastes:
            if not (0 <= start <= end <= len(new)):
                raise ValueError(f"paste range {start}..{end} is outside the text")
            pasted = {"kind": "pasted", "source": source}
            for k in range(start, end):
                if k in inserted:
                    after[k] = pasted
    return _record(after)


def summary(record: dict | None, text: str) -> dict:
    """Shares of the text by origin kind, pasted shares by source, and the operators that wrote any of it.

    Every kind is reported at the same weight, so a small AI share is as plain as the rest."""
    total = len(text)
    counts = {k: 0 for k in KINDS}
    by_source: dict[str, int] = {}
    operators: list[dict] = []
    for o in _per_char(record, total):
        counts[o["kind"]] += 1
        if o["kind"] == "pasted":
            key = _source_key(o["source"])
            by_source[key] = by_source.get(key, 0) + 1
        elif o["kind"] == "operator":
            op = {"operator": o.get("operator"), "model": o.get("model")}
            if op not in operators:
                operators.append(op)

    def share(n: int) -> float:
        return round(n / total, 4) if total else 0.0

    return {"characters": total, "share": {k: share(n) for k, n in counts.items()},
            "pasted_by_source": {k: share(n) for k, n in sorted(by_source.items())}, "operators": operators}


def _source_key(source: dict) -> str:
    for k in ("artifact", "url", "app"):
        if source.get(k):
            return f"{k}:{source[k]}"
    return "unknown"


def version_hash(text: str) -> str:
    return "sha256:" + hashlib.sha256(text.encode("utf-8")).hexdigest()


def claim_check(record: dict | None, text: str, owned: Callable[[str], bool]) -> dict:
    """Check the claim "original human content, no AI" against the record of ``text``.

    It passes only if no span is operator or unrecorded, and every pasted span comes from an artifact the author
    owns (``owned(artifact_id)``). The result is bound to the checked text by its hash, and its assertions are
    shaped to line up with C2PA: created and edited actions, and an AI disclosure for each operator region."""
    failures: list[dict] = []
    regions: list[dict] = []
    for start, end, i in (record or {"spans": [[0, len(text), 0]] if text else []})["spans"]:
        o = record["origins"][i] if record else UNRECORDED
        region = {"start": start, "end": end, "origin": o}
        regions.append(region)
        if o["kind"] == "operator":
            failures.append({**region, "reason": "written or changed by an operator"})
        elif o["kind"] == "unrecorded":
            failures.append({**region, "reason": "in the document before its record began"})
        elif o["kind"] == "pasted":
            art = o["source"].get("artifact")
            if not (art and owned(art)):
                failures.append({**region, "reason": f"pasted from {_source_key(o['source'])}"})
    kinds = {r["origin"]["kind"] for r in regions}
    actions = [{"action": "c2pa.created"}]
    if len(regions) > 1 or kinds - {"typed"}:
        actions.append({"action": "c2pa.edited"})
    for r in regions:
        if r["origin"]["kind"] == "operator":
            actions.append({"action": "c2pa.edited", "digitalSourceType": AI_SOURCE_TYPE,
                            "region": {"type": "text", "start": r["start"], "end": r["end"]},
                            "softwareAgent": r["origin"].get("model") or r["origin"].get("operator")})
    return {"claim": CLAIM, "passed": not failures, "version_hash": version_hash(text),
            "summary": summary(record, text), "failures": failures,
            "assertions": [{"label": "c2pa.actions", "data": {"actions": actions}}], "limit": LIMIT}
