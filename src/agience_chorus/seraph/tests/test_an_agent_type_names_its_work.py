"""An agent's own fields (vnd.agience.agent+json): the role it works under, the queue it works, the subscription
that delivers the queue's items and the handler that does one item. Delivery is at least once, so the type says a
handler is idempotent per item id; how many items it works at once comes from the node, never a field to set; and
no field names a model or vendor."""
from __future__ import annotations

import json
from pathlib import Path

TYPE = (Path(__file__).resolve().parents[1] / "ui" / "application"
        / "vnd.agience.agent+json" / "type.json")


def _type():
    return json.loads(TYPE.read_text(encoding="utf-8"))


def test_the_agent_type_links_its_role_queue_subscription_and_handler():
    s = _type()["context_schema"]
    want = {"role": "application/vnd.agience.role+json",
            "subscription": "application/vnd.agience.subscription+json",
            "handler": "application/vnd.agience.operator+json"}
    for field, ct in want.items():
        assert s[field]["type"] == "string" and s[field]["editor"] == "link" and s[field]["mutable"] is True
        assert s[field]["x-content-types"] == [ct]
    assert s["queue"]["editor"] == "link" and s["queue"]["mutable"] is True


def test_the_handler_contract_says_idempotent_per_item_id():
    t = _type()
    for text in (t["description"], t["context_schema"]["handler"]["description"]):
        assert "idempotent per item id" in text
        assert "at least once" in text


def test_concurrency_is_derived_not_set():
    c = _type()["context_schema"]["concurrency"]
    assert c["type"] == "integer" and c["mutable"] is False
    assert "1 by default" in c["description"] and "resource envelope" in c["description"]


def test_no_field_names_a_model_or_vendor():
    s = _type()["context_schema"]
    for field in s:
        assert not any(w in field.lower() for w in ("model", "vendor", "provider", "llm"))
