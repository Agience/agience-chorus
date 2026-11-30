"""FR-044: an exported document carries its authorship summary and claim check, bound to the exported text."""

import asyncio
import json

from agience_chorus.astra import authorship as a
from agience_chorus.astra import server


def test_the_export_carries_the_text_its_summary_and_its_check(monkeypatch):
    text = "mine, then quoted"
    record = a.apply_write(None, "", text, a.TYPED, pastes=[(11, 17, {"app": "clipboard"})])
    doc = {"id": "doc-1", "created_by": "u1", "content_type": "text/markdown",
           "context": json.dumps({"title": "Essay", "authorship": {"record": record, "text_hash": a.version_hash(text)}})}

    async def read(_id):
        return doc, text, "etag-1"

    monkeypatch.setattr(server, "_read_document", read)
    answer = json.loads(asyncio.run(server.export_document("doc-1")))

    export = answer["export"]
    assert answer["status"] == "ok" and export["format"] == server.AUTHORSHIP_EXPORT_FORMAT
    assert export["text"] == text and export["title"] == "Essay"
    assert answer["filename"] == "doc-1.authorship.json"
    check = export["authorship"]
    assert check["version_hash"] == a.version_hash(export["text"])
    assert check["summary"]["share"]["pasted"] > 0 and not check["passed"]
