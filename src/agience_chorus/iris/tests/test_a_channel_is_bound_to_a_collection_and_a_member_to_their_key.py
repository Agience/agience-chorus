"""A channel outside Agience is configured by artifacts, not by the adapter's environment (B-9146):
a channel binding ties one of its conversations to a collection, and a channel member ties a
person's account there to the secret holding the grant key they issued, released to the adapter as
an MCP server's transport secret is, so each member's messages are answered on their own key."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

UI = Path(__file__).resolve().parents[1] / "ui" / "application"


def _type(name: str) -> dict:
    return json.loads((UI / name / "type.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("name,fixed", [
    ("vnd.agience.channel-binding+json", ("channel", "conversation")),
    ("vnd.agience.channel-member+json", ("channel", "member")),
])
def test_each_names_its_channel_and_its_place_there_for_good(name, fixed):
    t = _type(name)
    assert t["content_type"] == "application/" + name
    for field in fixed:
        assert t["context_schema"][field]["mutable"] is False


def test_a_member_names_their_key_and_holds_it_only_sealed_to_the_adapter_s_host():
    member = _type("vnd.agience.channel-member+json")["context_schema"]
    assert member["key"]["type"] == "string" and member["sealed_key"]["type"] == "object"
    assert "secret_id" not in member and "secrets_used_by" not in _type("vnd.agience.channel-member+json")


def test_a_key_names_the_persona_its_token_is_sealed_to_and_mantle_seals_it():
    key = json.loads((UI.parents[2] / "seraph" / "ui" / "application" / "vnd.agience.key+json"
                      / "type.json").read_text(encoding="utf-8"))
    assert key["context_schema"]["sealed_to"]["mutable"] is False
    assert key["fields"]["token_hash"]["on_create"]["seals_to"] == "sealed_to"


@pytest.mark.parametrize("persona,name", [
    ("iris", "vnd.agience.mcp-server+json"),
    ("iris", "vnd.agience.authorizer+json"),
    ("lumen", "vnd.agience.llm-connection+json"),
])
def test_each_type_whose_artifacts_release_a_secret_names_the_persona_that_uses_it(persona, name):
    """Mantle releases a credential for an artifact only to the persona its type names."""
    found = list(UI.parents[2].glob("*/ui/application/%s/type.json" % name))
    assert len(found) == 1, name
    assert json.loads(found[0].read_text(encoding="utf-8"))["secrets_used_by"] == persona
