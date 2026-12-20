"""Disconnecting a source undoes its connect: the token is revoked at the provider (which then
refuses it), and the credential, the authorizer, every source reading through it and their timers
are deleted; the items the sources brought in are deleted only when the person asks. A provider that
does not take the token back, or gives no way to, leaves everything in place to try again."""
from __future__ import annotations

import asyncio
import json
from urllib.parse import parse_qs

import httpx
import pytest

from agience_chorus.iris import connect as c
from agience_chorus.iris import sources

MANTLE = "http://mantle.test"
REVOKE = "https://tokens.example/revoke"
GOOGLE = {"client_id": "platform-google", "client_secret": "platform-secret",
          "authorize_url": "https://accounts.example/auth", "token_url": "https://tokens.example/token",
          "revoke_url": REVOKE}
KINDS = [{"kind": "gmail", "label": "Gmail"}, {"kind": "google_calendar", "label": "Google Calendar"}]
HEADERS = {"Authorization": "Bearer person-delegation"}


class World:
    """A fake Mantle holding artifacts by container, and a fake provider that issues one refresh
    token, revokes it, and refuses a revoked token at its token URL."""

    def __init__(self, revoke_answer=None):
        self.store, self.live, self.revoked = {}, set(), []
        self.revoke_answer = revoke_answer

    def put(self, container, content_type, context, content=""):
        aid = "a%d" % (len(self.store) + 1)
        self.store[aid] = {"id": aid, "container": container, "content_type": content_type,
                           "context": context, "content": content}
        return aid

    def handle(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.startswith(MANTLE):
            assert request.headers["Authorization"] == HEADERS["Authorization"]
            path = request.url.path.strip("/").split("/")
            if request.method == "POST":
                body = json.loads(request.content)
                return httpx.Response(201, json={"id": self.put(body["container_id"], body["content_type"],
                                                                body["context"], body["content"])})
            if request.method == "DELETE":
                return httpx.Response(200 if self.store.pop(path[1], None) else 404, json={})
            if len(path) == 3 and path[2] == "children":
                kind = request.url.params.get("content_type")
                return httpx.Response(200, json={"items": [a for a in self.store.values()
                                                           if a["container"] == path[1] and a["content_type"] == kind]})
            got = self.store.get(path[1])
            return httpx.Response(200, json=got) if got else httpx.Response(404, json={})
        form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        if url == REVOKE:
            self.revoked.append(form)
            if self.revoke_answer:
                return httpx.Response(self.revoke_answer[0], **self.revoke_answer[1])
            self.live.discard(form["token"])
            return httpx.Response(200, json={})
        if form.get("grant_type") == "authorization_code":
            self.live.add("1//refresh")
            return httpx.Response(200, json={"refresh_token": "1//refresh", "scope": "mail calendar"})
        ok = form.get("refresh_token") in self.live
        return httpx.Response(200 if ok else 400, json={"access_token": "ya29"} if ok else {"error": "invalid_grant"})

    def go(self, coro):
        async def run():
            async with httpx.AsyncClient(transport=httpx.MockTransport(self.handle)) as http:
                return await coro(http)
        return asyncio.run(run())

    def connect(self, client=GOOGLE):
        made = self.go(lambda http: c.connect(http, MANTLE, HEADERS, provider="google", label="Google",
                                              client=client, client_ref="platform:google", kinds=KINDS,
                                              into="inbox-1", code="code", code_verifier="v",
                                              redirect_uri="https://app.example/cb"))
        for s in made:
            self.put("inbox-1", c.TIMER_TYPE, {"timer": {"target": {"artifact_id": s["id"], "operation": "read"}}})
            self.put("inbox-1", sources.MESSAGE_TYPE, {"source": s["id"], "channel": "gmail"}, "hello")
        self.put("inbox-1", sources.MESSAGE_TYPE, {"title": "my own note"}, "mine")
        return [s["id"] for s in made]

    def disconnect(self, source, client=GOOGLE, **kw):
        async def platform(ref):
            assert ref == "platform:google"
            return client

        async def release(credential, card, endpoint):
            held = json.loads(self.store[card]["content"])
            assert credential == held["refresh_token_artifact_id"]
            allowed = json.loads(self.store[credential]["context"])["allowed_endpoints"]
            assert endpoint in allowed, "released only where the credential names"
            return json.loads(self.store[credential]["content"])["value"]
        return self.go(lambda http: c.disconnect(http, MANTLE, HEADERS, source, client=platform,
                                                 release=release, **kw))

    def kinds(self):
        return sorted(a["content_type"].rsplit(".", 1)[-1] for a in self.store.values())

    def token_works(self):
        return self.go(lambda http: http.post(GOOGLE["token_url"], data={
            "grant_type": "refresh_token", "refresh_token": "1//refresh"})).status_code == 200


def test_a_connect_releases_its_token_for_the_providers_revoke_url():
    world = World()
    world.connect()
    (cred,) = [a for a in world.store.values() if a["content_type"] == c.CREDENTIAL_TYPE]
    assert json.loads(cred["context"])["allowed_endpoints"] == [GOOGLE["token_url"], REVOKE]


def test_disconnect_revokes_at_the_provider_and_removes_the_account_and_its_timers():
    world = World()
    gmail, calendar = world.connect()
    assert world.token_works()
    done = world.disconnect(gmail)
    assert not world.token_works(), "the provider no longer honours the token"
    assert world.revoked == [{"token": "1//refresh", "token_type_hint": "refresh_token",
                              "client_id": "platform-google"}]
    assert done["revoked"] and done["sources"] == sorted([gmail, calendar]) and len(done["timers"]) == 2
    assert done["items"] == 0
    assert world.kinds() == ["message+json"] * 3, "the items are kept unless the person asks"


def test_disconnect_with_removal_deletes_what_the_sources_brought_in_and_nothing_else():
    world = World()
    _, calendar = world.connect()
    done = world.disconnect(calendar, remove_items=True)
    assert done["items"] == 2
    assert [a["content"] for a in world.store.values()] == ["mine"]


@pytest.mark.parametrize("answer", [(503, {}), (200, {"ok": False, "error": "nope"})])
def test_a_token_the_provider_does_not_take_back_leaves_everything_in_place(answer):
    world = World(revoke_answer=(answer[0], {"json": answer[1]}))
    gmail, _ = world.connect()
    before = dict(world.store)
    with pytest.raises(c.Refused):
        world.disconnect(gmail)
    assert world.store == before and world.token_works()


def test_a_provider_with_no_revoke_url_is_refused_before_anything_is_removed():
    world = World()
    client = {k: v for k, v in GOOGLE.items() if k != "revoke_url"}
    gmail, _ = world.connect(client)
    before = dict(world.store)
    with pytest.raises(c.Refused):
        world.disconnect(gmail, client=client)
    assert world.store == before and world.revoked == []


GITHUB = {"client_id": "gh-client", "client_secret": "gh-secret",
          "revoke_url": "https://api.github.example/applications/gh-client/grant",
          "revoke_request": {"method": "DELETE", "body": "json", "token_field": "access_token", "client_auth": True}}


class GitHubGrants:
    """A provider whose revoke deletes the app's grant: DELETE with the client's basic auth and the
    token in a JSON body, as GitHub's is; a deleted grant's token is refused, and is gone (404)."""

    def __init__(self):
        self.live, self.calls = {"gho_token"}, []

    def handle(self, request: httpx.Request) -> httpx.Response:
        import base64
        if request.method == "GET":
            return httpx.Response(200 if request.headers.get("Authorization") == "token gho_token"
                                  and "gho_token" in self.live else 401, json={})
        self.calls.append(request)
        assert request.method == "DELETE" and str(request.url) == GITHUB["revoke_url"]
        assert request.headers["Authorization"] == "Basic " + base64.b64encode(b"gh-client:gh-secret").decode()
        token = json.loads(request.content)["access_token"]
        if token not in self.live:
            return httpx.Response(404, json={"message": "Not Found"})
        self.live.discard(token)
        return httpx.Response(204)

    def run(self, coro):
        async def go():
            async with httpx.AsyncClient(transport=httpx.MockTransport(self.handle)) as http:
                return await coro(http)
        return asyncio.run(go())


def test_a_revoke_that_deletes_the_grant_with_the_clients_auth_is_configuration_not_code():
    gh = GitHubGrants()
    works = lambda: gh.run(lambda http: http.get("https://api.github.example/notifications",  # noqa: E731
                                                 headers={"Authorization": "token gho_token"})).status_code
    assert works() == 200
    gh.run(lambda http: c.revoke(http, GITHUB, "gho_token", "access_token"))
    assert works() == 401, "the provider no longer honours the token"
    gh.run(lambda http: c.revoke(http, GITHUB, "gho_token", "access_token"))   # gone already: revoked
    assert len(gh.calls) == 2
    import inspect
    assert "github" not in inspect.getsource(c.revoke).lower()
