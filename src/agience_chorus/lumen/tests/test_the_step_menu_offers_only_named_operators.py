"""A workflow's catalog names each operator as Lumen reads it, and leaves the name empty when it
cannot: the person's view reads a sealed one in their session, and offers none that is still
unnamed, such as a persona tool's own definition, which Crystal keeps in the platform operators'
collection with no title (B-7093)."""
import asyncio
import json

import httpx

from agience_chorus.lumen import server


def test_an_operator_lumen_cannot_name_is_left_unnamed_not_called_operator(monkeypatch):
    def mantle(request):
        path, kind = request.url.path, request.url.params.get("content_type", "")
        if path.endswith("/platform-operators"):
            body = {"items": [{"id": "op-a", "slug": "a", "may_invoke": True}]}
        elif path.endswith("/visible") and kind == server._OPERATOR_TYPE:
            body = {"items": [
                {"id": "op-a", "content_type": server._OPERATOR_TYPE, "context": {"title": "Ask"}},
                {"id": "mine-1", "created_by": "u-1", "content_type": server._OPERATOR_TYPE,
                 "name": "My check", "context": {}},
                {"id": "tool-1", "content_type": server._OPERATOR_TYPE,
                 "context": {"id": "lumen.run_workflow", "entry": {"tool": "run_workflow"}}}]}
        elif path.endswith("/visible"):
            body = {"items": [{"id": "ws-1", "created_by": "u-1", "created_time": "1"}]}
        elif path.endswith("/children"):
            body = {"items": []}
        else:
            body = {"id": "wf-1", "collection_id": "ws-1"}
        return httpx.Response(200, json=body)

    real = httpx.AsyncClient
    monkeypatch.setattr(server.httpx, "AsyncClient",
                        lambda **kw: real(transport=httpx.MockTransport(mantle), **kw))
    monkeypatch.setattr(server, "_require_user_headers", lambda: {"Authorization": "Bearer t"})
    monkeypatch.setattr(server, "_get_delegation_user_id", lambda: "u-1")

    out = json.loads(asyncio.run(server.workflow_catalog(
        "wf-1", context={"runs_to": "runs-1", "run": {"type": "workflow", "steps": []}})))

    assert [(o["id"], o["title"]) for o in out["operators"]] == [
        ("op-a", "Ask"), ("mine-1", "My check"), ("tool-1", "")]
