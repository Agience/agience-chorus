"""The workflow view shows a workflow's steps once workflow_catalog answers, and the drive gives it 10 s.
The catalog's Mantle reads do not depend on one another, so it asks them together: on a busy node its
answer takes as long as the slowest read, not the sum of them (B-1871)."""
import asyncio
import json

import httpx

from agience_chorus.lumen import server

#: Each Mantle read in this test takes this long, so reads asked one at a time show up as an overlap of 1.
DELAY = 0.2


def test_the_catalog_asks_mantle_its_reads_together(monkeypatch):
    state = {"now": 0, "most": 0, "paths": []}

    async def mantle(request):
        state["now"] += 1
        state["most"] = max(state["most"], state["now"])
        state["paths"].append(request.url.path)
        await asyncio.sleep(DELAY)
        state["now"] -= 1
        path, kind = request.url.path, request.url.params.get("content_type", "")
        if path.endswith("/platform-operators"):
            body = {"items": [{"id": "op-a", "slug": "a", "may_invoke": True},
                              {"id": "op-b", "slug": "b", "may_invoke": True}]}
        elif path.endswith("/visible") and kind == server._OPERATOR_TYPE:
            body = {"items": []}
        elif path.endswith("/visible"):
            body = {"items": [{"id": "ws-1", "created_by": "u-1", "created_time": "1"}]}
        elif path.endswith("/children"):
            body = {"items": []}
        elif path.rstrip("/").endswith("op-a") or path.rstrip("/").endswith("op-b"):
            oid = "op-a" if path.rstrip("/").endswith("op-a") else "op-b"
            body = {"id": oid, "content_type": server._OPERATOR_TYPE, "context": {"title": oid.upper()}}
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

    assert [o["id"] for o in out["operators"]] == ["op-a", "op-b"], out
    assert out["inbox_id"] == "ws-1" and out["workspace_id"] == "ws-1", out
    assert "operators_error" not in out, out
    assert sum(p.endswith("/children") for p in state["paths"]) == 2, state["paths"]
    # The two listings, the steps' links, the runs and the workspaces are in flight at once.
    assert state["most"] >= 5, f"at most {state['most']} Mantle reads were in flight together"
