"""Astra's document write sends Mantle the text alone and answers with the authorship record.

Astra reads as a narrowed delegation, which is not shown the person's sealed context keys (the
title among them). A context rebuilt from that read and written back would erase them in the
store, so the write carries no context; the editor keeps the record in the person's own copy and
stores it with the person's own write.
"""

import asyncio
import json

import httpx

from agience_chorus.astra import server


def test_the_write_sends_no_context_and_answers_with_the_record(monkeypatch):
    sent = {}

    class _Client:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def patch(self, url, **kwargs):
            sent.update(kwargs.get("json") or {})
            return httpx.Response(200, json={}, headers={"ETag": '"e2"'},
                                  request=httpx.Request("PATCH", url))

    async def read(_id):
        # What a narrowed reader is shown: no title, no sealed keys.
        return {"id": "doc-1", "context": json.dumps({"content_type": "text/markdown"})}, "old", '"e1"'

    monkeypatch.setattr(server, "_read_document", read)
    monkeypatch.setattr(server, "_require_user_headers", lambda: {})
    monkeypatch.setattr(server.httpx, "AsyncClient", lambda: _Client())

    result = asyncio.run(server.mcp.call_tool("write_document", {"artifact_id": "doc-1", "content": "new text"}))
    content = result[0] if isinstance(result, tuple) else result
    answer = json.loads(content[0].text)

    assert sent == {"content": "new text"}
    assert answer["status"] == "ok" and answer["etag"] == '"e2"'
    assert answer["authorship"]["text_hash"] and answer["authorship"]["record"]
    assert "context" not in answer
