"""FR-044: Astra works out a write's authorship record from the text the caller holds and the record
stored with it, and reads and writes nothing; the caller stores the record with the text in one write."""

import asyncio
import json

from mcp.types import CallToolResult

from agience_chorus.astra import authorship as a
from agience_chorus.astra import server


def _call(args):
    result = asyncio.run(server.mcp.call_tool("record_write", args))
    if isinstance(result, CallToolResult):
        return result, json.loads(result.content[0].text)
    content = result[0] if isinstance(result, tuple) else result
    return result, json.loads(content[0].text)


def test_a_typed_write_keeps_the_stored_spans_and_adds_its_own(monkeypatch):
    monkeypatch.setattr(server, "_write_origin", lambda *_: a.TYPED)
    first = a.apply_write(None, "", "quoted", a.TYPED, pastes=[(0, 6, {"app": "clipboard"})])
    kept = json.dumps({"record": first, "text_hash": a.version_hash("quoted")})
    _, answer = _call({"before": "quoted", "after": "quoted, then mine", "authorship": kept})
    assert answer["status"] == "ok"
    got = answer["authorship"]
    assert got["text_hash"] == a.version_hash("quoted, then mine")
    assert got["record"] == a.apply_write(first, "quoted", "quoted, then mine", a.TYPED)
    assert answer["summary"]["share"]["pasted"] > 0 and answer["summary"]["share"]["typed"] > 0


def test_a_stale_record_counts_the_old_text_as_unrecorded(monkeypatch):
    monkeypatch.setattr(server, "_write_origin", lambda *_: a.TYPED)
    stale = json.dumps({"record": a.apply_write(None, "", "other", a.TYPED), "text_hash": a.version_hash("other")})
    _, answer = _call({"before": "old", "after": "old!", "authorship": stale})
    assert answer["authorship"]["record"] == a.apply_write(None, "old", "old!", a.TYPED)


def test_a_paste_range_outside_the_text_is_an_error(monkeypatch):
    monkeypatch.setattr(server, "_write_origin", lambda *_: a.TYPED)
    result, answer = _call({"before": "", "after": "abc", "pastes": json.dumps([[0, 9, {"app": "x"}]])})
    assert answer["status"] == "error" and "outside" in answer["reason"]
    assert isinstance(result, CallToolResult) and result.isError


def test_it_reads_and_writes_nothing(monkeypatch):
    monkeypatch.setattr(server, "_write_origin", lambda *_: a.TYPED)

    def refuse(*_a, **_k):
        raise AssertionError("record_write called out")

    monkeypatch.setattr(server.httpx, "AsyncClient", refuse)
    _, answer = _call({"before": "", "after": "new"})
    assert answer["status"] == "ok"
