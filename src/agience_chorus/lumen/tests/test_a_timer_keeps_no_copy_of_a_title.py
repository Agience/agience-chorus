"""A timer holds what it points at by id, never a copy of a title.

A copy goes stale: a workflow picked while 'Untitled Workflow' and titled later still showed as
'Untitled Workflow' in its timer (B-5670). Schedule writes no title, the timer view saves none, and
the view names every pick as the person sees it now, read in their own session on each open."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from agience_chorus.lumen import server as L
from agience_chorus.lumen.tests.test_a_run_is_recorded_and_its_outputs_flow import Scheduling

VIEW = (Path(L.__file__).parent / "ui" / "application" / "vnd.agience.timer+json" / "view.html").read_text(
    encoding="utf-8")


@pytest.mark.asyncio
async def test_schedule_writes_no_title_copy(monkeypatch):
    world = Scheduling({"title": "Morning check", "run": {"type": "workflow", "steps": []}})
    world.docs["inbox-1"] = {"id": "inbox-1", "name": "Inbox"}
    monkeypatch.setattr(L.httpx, "AsyncClient", world.client())
    monkeypatch.setattr(L, "_require_user_headers", lambda: {"Authorization": "Bearer d"})
    await L.schedule_action("ws-1", "wf", every_minutes=30, inbox_to="inbox-1")
    timer = json.loads(world.created[-1]["context"])["timer"]
    assert timer["target"]["artifact_id"] == "wf" and timer["inbox_to"] == "inbox-1"
    assert "titles" not in timer


def test_the_view_saves_no_title_and_reads_every_pick_on_open():
    assert "timer.titles =" not in VIEW
    assert "delete timer.titles" in VIEW, "a title an older timer holds is dropped at its next save"
    name_all = VIEW[VIEW.index("async function nameAll"):]
    name_all = name_all[:name_all.index("function onPicked")]
    assert "describe_items" in name_all
    assert not re.search(r"\.filter\(", name_all), "every pick is read, not only an untitled one"
    render = VIEW[VIEW.index("function render()"):]
    assert "nameAll()" in render[:render.index("function showError")]
