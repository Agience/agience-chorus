"""A document write Mantle refuses comes back as a tool error, with the same JSON body the editor reads."""

import asyncio
import json
import pathlib

import httpx
from mcp.types import CallToolResult

from agience_chorus.astra import server


class _Client:
    def __init__(self, status, body):
        self.status, self.body = status, body

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def patch(self, url, **kwargs):
        return httpx.Response(self.status, json=self.body, request=httpx.Request("PATCH", url))


def _write(monkeypatch, status, body):
    async def read(_id):
        return {"id": "doc-1", "context": "{}"}, "old", "etag-1"

    monkeypatch.setattr(server, "_read_document", read)
    monkeypatch.setattr(server, "_require_user_headers", lambda: {})
    monkeypatch.setattr(server.httpx, "AsyncClient", lambda: _Client(status, body))
    return asyncio.run(server.mcp.call_tool("write_document", {"artifact_id": "doc-1", "content": "new"}))


def test_a_refused_write_sets_is_error_and_keeps_its_reason(monkeypatch):
    result = _write(monkeypatch, 503, {"detail": "seal pending"})

    assert isinstance(result, CallToolResult) and result.isError
    answer = json.loads(result.content[0].text)
    assert answer["status"] == "error" and "503" in answer["reason"]
    assert answer["detail"] == "seal pending"


def test_a_saved_write_is_not_an_error(monkeypatch):
    result = _write(monkeypatch, 200, {})

    assert not isinstance(result, CallToolResult) or not result.isError
    content = result[0] if isinstance(result, tuple) else result
    assert json.loads(content[0].text)["status"] == "ok"


def test_an_answer_that_reports_a_failure_is_recognised():
    from agience_chorus._tool_errors import failed

    assert failed('{"status": "error", "reason": "x"}') and failed('{"error": "x"}')
    assert failed('{"content": [], "isError": true}')
    assert not failed('{"status": "ok"}') and not failed('{"error": null}') and not failed("plain text")


def test_every_persona_server_is_built_on_persona_mcp():
    root = pathlib.Path(server.__file__).resolve().parents[1]
    servers = sorted(root.glob("*/server.py"))
    assert len(servers) >= 7
    for path in servers:
        text = path.read_text(encoding="utf-8")
        assert "FastMCP(" not in text and "mcp = PersonaMCP(" in text, path.parent.name
