"""FR-044: an exported document carries its authorship summary and claim check, bound to the exported text."""

import asyncio
import json

from agience_chorus.astra import authorship as a
from agience_chorus.astra import server


def test_the_export_carries_the_text_its_summary_and_its_check():
    text = "mine, then quoted"
    record = a.apply_write(None, "", text, a.TYPED, pastes=[(11, 17, {"app": "clipboard"})])
    kept = json.dumps({"record": record, "text_hash": a.version_hash(text)})
    answer = json.loads(asyncio.run(server.export_document("doc-1", text, kept, title="Essay")))

    export = answer["export"]
    assert answer["status"] == "ok" and export["format"] == server.AUTHORSHIP_EXPORT_FORMAT
    assert export["text"] == text and export["title"] == "Essay"
    assert answer["filename"] == "doc-1.authorship.json"
    check = export["authorship"]
    assert check["version_hash"] == a.version_hash(export["text"])
    assert check["summary"]["share"]["pasted"] > 0 and not check["passed"]


def test_text_pasted_from_what_the_author_made_passes_the_check():
    text = "from my notes"
    record = a.apply_write(None, "", text, a.TYPED, pastes=[(0, 13, {"artifact": "notes-1"})])
    kept = json.dumps({"record": record, "text_hash": a.version_hash(text)})
    theirs = json.loads(asyncio.run(server.export_document("doc-1", text, kept)))
    mine = json.loads(asyncio.run(server.export_document("doc-1", text, kept, author_made='["notes-1"]')))
    assert not theirs["export"]["authorship"]["passed"] and mine["export"]["authorship"]["passed"]
