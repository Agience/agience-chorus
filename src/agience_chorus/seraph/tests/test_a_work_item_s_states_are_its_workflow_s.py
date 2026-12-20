"""A work item's states are its workflow's: the type's own is the queue Mantle guards, its holder is
whoever claimed it, stamped by Mantle, and it carries the fields a queue reads. Its queue takes items by
priority, P0 first, narrows a claim by role, and holds a claim under a lease of its own."""
from __future__ import annotations

import json
from pathlib import Path

TYPE = (Path(__file__).resolve().parents[1] / "ui" / "application"
        / "vnd.agience.work-item+json" / "type.json")


def _type():
    return json.loads(TYPE.read_text(encoding="utf-8"))


def test_its_states_are_its_workflow_s_and_it_starts_where_the_workflow_does():
    t = _type()
    flow = t["workflow"]
    assert set(t["context_schema"]["state"]["enum"]) == set(flow["states"])
    assert "default" not in t["context_schema"]["state"]
    assert flow["initial"] == flow["queue"]["open"] == "pending"


def test_its_holder_is_stamped_at_claim_and_never_written_by_hand():
    t = _type()
    held = t["workflow"]["queue"]["held"]
    assert t["fields"]["holder"]["on_update"] == {"stamp": "caller", "when": "state", "to": [held]}
    assert t["context_schema"]["holder"]["mutable"] is False


def test_it_carries_the_fields_a_queue_reads():
    assert set(_type()["context_schema"]) >= {"title", "body", "state", "priority", "role", "holder"}


def test_its_queue_takes_p0_first_narrows_by_role_and_holds_a_claim_for_an_hour():
    t = _type()
    queue = t["workflow"]["queue"]
    assert queue["order"] == {"field": "priority", "values": ["P0", "P1", "P2", "P3", "P4"]}
    assert t["context_schema"]["priority"]["enum"] == queue["order"]["values"]
    assert queue["filter"] == ["role"] and set(queue["filter"]) <= set(t["context_schema"])
    assert queue["lease_s"] == 3600
