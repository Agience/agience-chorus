"""A work item names the workflow that moves it and takes its states from it, and its holder is
whoever claimed it, stamped by Mantle."""
from __future__ import annotations

import json
from pathlib import Path

TYPE = (Path(__file__).resolve().parents[1] / "ui" / "application"
        / "vnd.agience.work-item+json" / "type.json")


def _type():
    return json.loads(TYPE.read_text(encoding="utf-8"))


def test_its_states_are_not_fixed_by_the_type():
    t = _type()
    state = t["context_schema"]["state"]
    assert state["type"] == "string" and "values" not in state and state["mutable"] is True
    assert state["default"] == "open"
    assert t["context_schema"]["workflow"]["mutable"] is True
    assert "options" not in {f["path"]: f for f in t["ui"]["record"]["fields"]}["state"]


def test_its_holder_is_stamped_at_claim_and_never_written_by_hand():
    t = _type()
    assert t["fields"]["holder"]["on_update"] == {"stamp": "caller", "when": "state", "to": ["working"]}
    assert t["context_schema"]["holder"]["mutable"] is False
    assert {f["path"]: f for f in t["ui"]["record"]["fields"]}["holder"]["editable"] is False


def test_it_carries_the_fields_a_queue_reads():
    assert set(_type()["context_schema"]) >= {"title", "body", "state", "priority", "role", "holder", "workflow"}
