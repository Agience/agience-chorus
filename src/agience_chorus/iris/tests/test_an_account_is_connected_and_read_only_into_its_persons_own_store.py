"""A person's channel items go only to their own store. A platform's store is backed up, and its
backups restored in rehearsal, as the platform's, so there Iris connects no account and reads no
source: each refuses with the reason, before any delegation, provider or Mantle call."""
from __future__ import annotations

import asyncio
import json

import pytest

from agience_chorus.iris import server as iris

CALLS = {
    "connect_begin": dict(provider="google", scopes=["gmail"], redirect_uri="https://app.test/cb",
                          code_challenge="c", state="s"),
    "connect_finish": dict(provider="google", label="Gmail", code="code", code_verifier="v",
                           redirect_uri="https://app.test/cb", into="inbox", kinds=[{"kind": "gmail"}]),
    "read_source": dict(artifact_id="src-1"),
}


def _call(name):
    tool = getattr(iris, name)
    fn = getattr(tool, "fn", tool)
    return json.loads(asyncio.run(fn(**CALLS[name])))


@pytest.mark.parametrize("name", sorted(CALLS))
def test_on_a_store_that_is_not_the_persons_own_each_refuses_with_the_reason(name, monkeypatch):
    monkeypatch.delenv("IRIS_PERSONAL_STORE", raising=False)

    def no_delegation():
        raise AssertionError("refused before the delegation is read")
    monkeypatch.setattr(iris, "_require_user_headers", no_delegation)
    got = _call(name)
    assert got == {"error": "%s refused: %s" % (name, iris.NOT_YOUR_STORE)}


@pytest.mark.parametrize("name", sorted(CALLS))
def test_on_the_persons_own_store_each_goes_on_to_the_delegation(name, monkeypatch):
    monkeypatch.setenv("IRIS_PERSONAL_STORE", "1")

    def no_delegation():
        raise iris.MissingDelegationError("no delegation")
    monkeypatch.setattr(iris, "_require_user_headers", no_delegation)
    got = _call(name)
    assert iris.NOT_YOUR_STORE not in got["error"] and "no delegation" in got["error"]
