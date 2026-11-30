"""A timer made by Schedule carries the titles its view shows (`timer.titles`), so a timer opened
before anyone saves it shows the workflow's title as its Target, not the workflow's id (BUG-009)."""
from __future__ import annotations

import json

import pytest

from agience_chorus.lumen import server as L
from agience_chorus.lumen.tests.test_a_run_is_recorded_and_its_outputs_flow import Scheduling


def _timer_of(world):
    return json.loads(world.created[-1]["context"])["timer"]


@pytest.mark.asyncio
async def test_a_scheduled_workflow_timer_holds_the_workflows_title(monkeypatch):
    world = Scheduling({"title": "Morning check", "run": {"type": "workflow", "steps": []}})
    world.docs["inbox-1"] = {"id": "inbox-1", "name": "Inbox"}
    # The Runs collection Schedule makes is the fake's first post, `made-1`.
    world.docs["made-1"] = {"id": "made-1", "name": "Runs — Morning check"}
    monkeypatch.setattr(L.httpx, "AsyncClient", world.client())
    monkeypatch.setattr(L, "_require_user_headers", lambda: {"Authorization": "Bearer d"})
    await L.schedule_action("ws-1", "wf", every_minutes=30, inbox_to="inbox-1")
    titles = _timer_of(world)["titles"]
    assert titles["target"] == "Morning check"
    assert titles["results_to"] == "Runs — Morning check"
    assert titles["inbox_to"] == "Inbox"


@pytest.mark.asyncio
async def test_a_target_the_person_cannot_read_is_left_to_its_id(monkeypatch):
    world = Scheduling({"title": "One step", "run": {"type": "mcp-tool", "server": "sage", "tool": "x"}})
    monkeypatch.setattr(L.httpx, "AsyncClient", world.client())
    monkeypatch.setattr(L, "_require_user_headers", lambda: {"Authorization": "Bearer d"})
    await L.schedule_action("ws-1", "gone", every_minutes=30, context={"title": "Not theirs"})
    assert "titles" not in _timer_of(world)


@pytest.mark.asyncio
async def test_a_sealed_workflow_takes_its_title_from_the_persons_context(monkeypatch):
    # Lumen's persona delegation opens no sealed field: Mantle shows it the workflow with no context.
    # The title comes from the context the person's own session read, as the run tools take it.
    world = Scheduling({})
    world.docs["wf"] = {"id": "wf", "collection_id": "ws-1"}
    monkeypatch.setattr(L.httpx, "AsyncClient", world.client())
    monkeypatch.setattr(L, "_require_user_headers", lambda: {"Authorization": "Bearer d"})
    await L.schedule_action("ws-1", "wf", every_minutes=30, results_to="runs-1",
                            context={"title": "Acceptance workflow", "run": {"type": "workflow", "steps": []}})
    assert _timer_of(world)["titles"]["target"] == "Acceptance workflow"


def test_create_timer_passes_the_workflows_context():
    from pathlib import Path
    view = (Path(L.__file__).parent / "ui" / "application" / "vnd.agience.transform+json" / "view.html").read_text(
        encoding="utf-8")
    call = view[view.index("$('schedule').onclick"):]
    call = call[:call.index("tool('schedule_action'")]
    assert "context: ctx" in call
