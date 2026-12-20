"""A person's connected source mints its access token from two agreements: the platform's client
secret, released on the platform's own delegation for the client's token URL only, and the person's
refresh token, released on the person's delegation through their own authorizer. The platform's
secret is never asked for on the person's delegation, and an authorizer the person revoked mints
nothing."""
from __future__ import annotations

import asyncio
import json

import httpx
import pytest

from agience_chorus._secrets import SecretUnavailable
from agience_chorus.iris import server as iris

MANTLE = "http://mantle.test"
TOKEN_URL = "https://tokens.example/token"
PLATFORM_CLIENT, PERSON_AUTHZ = "platform-google-authz", "persons-authz"
PERSON = {"Authorization": "Bearer person-delegation"}
CONFIG = {"client": PLATFORM_CLIENT, "refresh_token_artifact_id": "persons-refresh", "scopes": "mail.read"}


class World:
    def __init__(self, revoked: bool = False):
        self.revoked, self.released, self.minted = revoked, [], []

    async def use_secret(self, client, mantle, secret_id, card_id, headers, persona, *, endpoint):
        self.released.append((secret_id, card_id, headers["Authorization"], endpoint))
        if secret_id == "persons-refresh" and self.revoked:
            raise SecretUnavailable("the subject holds no Invoke on the card and its credential")
        return {"platform-secret-cred": "platform-secret", "persons-refresh": "1//refresh"}[secret_id]

    def handle(self, request: httpx.Request) -> httpx.Response:
        if str(request.url) == "%s/artifacts/%s" % (MANTLE, PLATFORM_CLIENT):
            assert request.headers["Authorization"] == "Bearer platform-delegation"
            return httpx.Response(200, json={"content": json.dumps({
                "client_id": "platform-google", "authorize_url": "https://accounts.example/auth",
                "token_endpoint": TOKEN_URL, "client_secret_artifact_id": "platform-secret-cred"})})
        assert str(request.url) == TOKEN_URL
        self.minted.append(request.content.decode())
        return httpx.Response(200, json={"access_token": "ya29.minted"})

    def mint(self, monkeypatch):
        monkeypatch.setattr(iris, "MANTLE_URI", MANTLE)
        monkeypatch.setattr(iris, "_use_secret", self.use_secret)

        async def delegation(client):
            return "platform-delegation"
        monkeypatch.setattr(iris, "_platform_credential_delegation", delegation)

        async def go():
            async with httpx.AsyncClient(transport=httpx.MockTransport(self.handle)) as client:
                return await iris._gmail_access_token(client, dict(CONFIG), PERSON_AUTHZ, PERSON)
        return asyncio.run(go())


def test_the_platform_secret_and_the_persons_token_are_each_released_on_their_own_delegation(monkeypatch):
    world = World()
    assert world.mint(monkeypatch) == "ya29.minted"
    assert world.released == [
        ("platform-secret-cred", PLATFORM_CLIENT, "Bearer platform-delegation", TOKEN_URL),
        ("persons-refresh", PERSON_AUTHZ, "Bearer person-delegation", TOKEN_URL),
    ]
    (sent,) = world.minted
    assert "client_id=platform-google" in sent and "refresh_token=1%2F%2Frefresh" in sent


def test_the_platform_secret_is_never_asked_for_on_the_persons_delegation(monkeypatch):
    world = World()
    world.mint(monkeypatch)
    assert not [r for r in world.released if r[0] == "platform-secret-cred" and r[2] == PERSON["Authorization"]]


def test_an_authorizer_the_person_revoked_mints_nothing(monkeypatch):
    world = World(revoked=True)
    with pytest.raises(SecretUnavailable):
        world.mint(monkeypatch)
    assert world.minted == []
