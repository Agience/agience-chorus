"""Connecting a source in one action: the person's consent at a provider comes back as a
code, which Iris exchanges with the platform's client and turns into the person's own credential,
authorizer and a source of each kind in their Inbox, on their delegation. The token is written only
as the credential's content, released only where it is used, and never answered or logged."""
from __future__ import annotations

import asyncio
import json
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

from agience_chorus.iris import connect as c
from agience_chorus.iris import sources

MANTLE = "http://mantle.test"
GOOGLE = {"client_id": "platform-google", "client_secret": "platform-secret",
          "authorize_url": "https://accounts.example/auth", "token_url": "https://tokens.example/token",
          "authorize_params": {"access_type": "offline", "prompt": "consent"}}
KINDS = [{"kind": "gmail", "label": "Gmail"}, {"kind": "google_calendar", "label": "Google Calendar"}]
REDIRECT = "https://app.example/oauth/callback"


class World:
    """A fake Mantle that keeps what is created, and a fake provider that answers one code."""

    def __init__(self, tokens: dict, status: int = 200):
        self.tokens, self.status = tokens, status
        self.created, self.exchanged = [], []

    def handle(self, request: httpx.Request) -> httpx.Response:
        if str(request.url).startswith(MANTLE):
            assert request.headers["Authorization"] == "Bearer person-delegation"
            body = json.loads(request.content)
            body["id"] = "a%d" % (len(self.created) + 1)
            self.created.append(body)
            return httpx.Response(201, json={"id": body["id"]})
        self.exchanged.append(dict(parse_qs(request.content.decode())))
        return httpx.Response(self.status, json=self.tokens)

    def run(self, client=GOOGLE, kinds=KINDS, provider="google", label="Google"):
        async def go():
            async with httpx.AsyncClient(transport=httpx.MockTransport(self.handle)) as http:
                return await c.connect(http, MANTLE, {"Authorization": "Bearer person-delegation"},
                                       provider=provider, label=label, client=client,
                                       client_ref="platform:%s" % provider, kinds=kinds, into="inbox-1",
                                       code="the-code", code_verifier="the-verifier", redirect_uri=REDIRECT)
        return asyncio.run(go())

    def of(self, content_type):
        return [b for b in self.created if b["content_type"] == content_type]


def test_the_consent_page_asks_for_every_kinds_scopes_with_a_pkce_challenge():
    url = urlparse(c.consent_url(GOOGLE, ["mail.read", "calendar.read"], REDIRECT, "challenge", "st"))
    q = {k: v[0] for k, v in parse_qs(url.query).items()}
    assert url.scheme + "://" + url.netloc + url.path == GOOGLE["authorize_url"]
    assert q == {"response_type": "code", "client_id": "platform-google", "redirect_uri": REDIRECT,
                 "scope": "mail.read calendar.read", "state": "st", "code_challenge": "challenge",
                 "code_challenge_method": "S256", "access_type": "offline", "prompt": "consent"}
    assert "platform-secret" not in url.query


@pytest.mark.parametrize("uri", ["http://evil.example/cb", "http://localhost.evil.example/cb",
                                 "http://127.0.0.1.evil.example/cb", "ftp://127.0.0.1/cb", "https:///cb"])
def test_a_consent_comes_back_only_over_https(uri):
    with pytest.raises(c.Refused):
        c.consent_url(GOOGLE, ["s"], uri, "challenge", "st")


@pytest.mark.parametrize("uri", ["http://localhost:9804/cb", "http://127.0.0.1:9804/cb", "http://[::1]:9804/cb"])
def test_a_consent_comes_back_over_http_on_loopback(uri):
    assert parse_qs(urlparse(c.consent_url(GOOGLE, ["s"], uri, "challenge", "st")).query)["redirect_uri"] == [uri]


def test_a_refresh_token_becomes_the_persons_credential_released_only_for_the_token_url():
    world = World({"refresh_token": "1//refresh", "access_token": "ya29.short", "scope": "mail.read calendar.read"})
    made = world.run()
    (sent,) = world.exchanged
    assert sent["code"] == ["the-code"] and sent["code_verifier"] == ["the-verifier"]
    assert sent["client_secret"] == ["platform-secret"] and sent["redirect_uri"] == [REDIRECT]
    (cred,) = world.of(c.CREDENTIAL_TYPE)
    assert json.loads(cred["content"]) == {"value": "1//refresh"}
    assert json.loads(cred["context"])["allowed_endpoints"] == [GOOGLE["token_url"]]
    (authz,) = world.of(c.AUTHORIZER_TYPE)
    held = json.loads(authz["content"])
    assert held["refresh_token_artifact_id"] == "a1" and held["client"] == "platform:google"
    assert held["token_endpoint"] == GOOGLE["token_url"]
    assert [json.loads(s["content"]) for s in world.of(sources.SOURCE_TYPE)] == [
        {"kind": "gmail", "authorizer": "a2", "into": "inbox-1"},
        {"kind": "google_calendar", "authorizer": "a2", "into": "inbox-1"}]
    assert made == [{"id": "a3", "title": "Gmail"}, {"id": "a4", "title": "Google Calendar"}]
    # The tokens live only in the credential's content: no context, no other artifact, no answer.
    for body in world.created:
        assert "ya29.short" not in json.dumps(body)
        if body is not cred:
            assert "1//refresh" not in json.dumps(body)
    assert "refresh" not in json.dumps(made)


def test_a_token_that_does_not_expire_is_released_only_for_the_api_its_kinds_read():
    world = World({"access_token": "gho_token", "scope": "notifications"})
    world.run(client=dict(GOOGLE, authorize_params={}), kinds=[{"kind": "github", "label": "GitHub"}],
              provider="github", label="GitHub")
    (cred,) = world.of(c.CREDENTIAL_TYPE)
    assert json.loads(cred["context"])["allowed_endpoints"] == [sources.GITHUB_NOTIFICATIONS_URL]
    assert json.loads(world.of(c.AUTHORIZER_TYPE)[0]["content"])["token_artifact_id"] == "a1"


def test_a_code_the_provider_refuses_writes_nothing():
    world = World({"error": "invalid_grant"}, status=400)
    with pytest.raises(c.Refused, match="invalid_grant"):
        world.run()
    assert world.created == []


def test_a_kind_no_source_reads_is_refused_before_any_exchange():
    world = World({"refresh_token": "1//refresh"})
    with pytest.raises(c.Refused):
        world.run(kinds=[{"kind": "fax", "label": "Fax"}])
    assert world.exchanged == [] and world.created == []


# A provider that takes a person's own scopes under another name and answers their token under a
# key of its own (Slack's user_scope, comma-separated, and authed_user) is one more client config.
SLACK_SHAPED = {"client_id": "platform-slack", "client_secret": "platform-secret",
                "authorize_url": "https://slack.example/oauth/v2/authorize",
                "token_url": "https://slack.example/api/oauth.v2.access",
                "scope_param": "user_scope", "scope_separator": ",", "tokens_at": "authed_user"}


def test_a_client_says_where_its_scopes_go():
    url = urlparse(c.consent_url(SLACK_SHAPED, ["im:history", "search:read"], REDIRECT, "ch", "st"))
    q = {k: v[0] for k, v in parse_qs(url.query).items()}
    assert q["user_scope"] == "im:history,search:read" and "scope" not in q


def test_a_client_says_where_its_tokens_come_back():
    w = World({"ok": True, "access_token": "the-bot-token",
               "authed_user": {"id": "U1", "access_token": "the-person-token", "scope": "im:history"}})
    w.run(client=SLACK_SHAPED, kinds=[{"kind": "gmail", "label": "Mail"}], provider="slack", label="Slack")
    [cred] = w.of(c.CREDENTIAL_TYPE)
    assert json.loads(cred["content"]) == {"value": "the-person-token"}


def test_a_refusal_in_a_200_answer_writes_nothing():
    w = World({"ok": False, "error": "invalid_code"})
    with pytest.raises(c.Refused, match="invalid_code"):
        w.run(client=SLACK_SHAPED, kinds=[{"kind": "gmail", "label": "Mail"}], provider="slack", label="Slack")
    assert w.created == []
