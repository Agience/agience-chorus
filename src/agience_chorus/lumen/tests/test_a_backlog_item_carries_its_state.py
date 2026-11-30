"""A backlog item carries where it is: open → working → in_cut → validated → shipped → closed
(out of the open Backlog, with the release it closed in)."""
from __future__ import annotations

import json
from pathlib import Path

TYPE = (Path(__file__).resolve().parents[1] / "ui" / "application"
        / "vnd.agience.backlog-item+json" / "type.json")


def test_the_states_are_the_loop_in_order_and_editable():
    t = json.loads(TYPE.read_text(encoding="utf-8"))
    assert t["content_type"] == "application/vnd.agience.backlog-item+json"
    state = t["context_schema"]["state"]
    assert state["type"] == "enum" and state["mutable"] is True
    assert state["values"] == ["open", "working", "in_cut", "validated", "shipped", "closed"]
    assert t["context_schema"]["size"]["values"] == ["S", "M", "L"]
    assert t["ui"]["creatable"] is True
    assert t["ui"]["resource_uri"] == "ui://astra/vnd.agience.record.html"


def test_a_closed_item_names_the_release_it_closed_in():
    t = json.loads(TYPE.read_text(encoding="utf-8"))
    closed_in = t["context_schema"]["closed_in"]
    assert closed_in["type"] == "string" and closed_in["mutable"] is True
    assert "release" in closed_in["description"]


def test_its_window_edits_the_state_within_its_values():
    """The record viewer offers state, priority and size as selects limited to the type's own
    values, and closed_in as text."""
    t = json.loads(TYPE.read_text(encoding="utf-8"))
    fields = {f["path"]: f for f in t["ui"]["record"]["fields"]}
    for path in ("state", "priority", "size"):
        f = fields[path]
        assert f["editable"] is True and f["editor"] == "select"
        assert f["options"] == t["context_schema"][path]["values"]
    assert "closed" in fields["state"]["options"]
    assert fields["closed_in"]["editable"] is True and fields["closed_in"].get("editor", "text") == "text"
    assert t["context_schema"]["priority"]["values"] == ["P0", "P1", "P2", "P3", "P4"]


def test_its_number_and_key_come_from_the_collections_provider_and_do_not_change():
    t = json.loads(TYPE.read_text(encoding="utf-8"))
    assert t["fields"]["number"]["on_create"] == {"from_edge": "numbered_by", "key": "key"}
    for path in ("number", "key"):
        assert t["context_schema"][path]["mutable"] is False
    provider = json.loads((TYPE.parents[1] / "vnd.agience.number-provider+json" / "type.json")
                          .read_text(encoding="utf-8"))
    assert set(provider["context_schema"]) >= {"prefix", "width", "last"}
    assert provider["on_create"] == {"does": "number"}


def test_only_open_items_show_by_default_and_each_later_state_is_a_chip():
    t = json.loads(TYPE.read_text(encoding="utf-8"))
    apart = t["view"]["apart"]
    later = t["context_schema"]["state"]["values"][1:]
    assert list(apart) == later
    for state in later:
        assert apart[state]["when"] == {"field": "context.state", "equals": state}
        assert apart[state]["label"]


def test_it_carries_who_works_it_and_what_it_points_at():
    t = json.loads(TYPE.read_text(encoding="utf-8"))
    fields = {f["path"] for f in t["ui"]["record"]["fields"]}
    for path in ("assignee", "role", "kind", "ref", "note"):
        spec = t["context_schema"][path]
        assert spec["type"] == "string" and spec["mutable"] is True
        assert path in fields
