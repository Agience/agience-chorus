"""What a linked person says in a bound Slack conversation is a conversation in Agience, through iris's
channel adapter.

The registry holds a channel binding (a Slack conversation to its collection) and a channel member (a
Slack user to the Key they made for the assistant, its token sealed to iris). A message from a linked member in a bound conversation
lands as one message artifact in its thread's collection inside the bound collection, on that
member's own key, once however often Slack delivers it; anyone unlinked, or a conversation unbound,
is not taken. An agent's reply written there is posted in the Slack thread once. Mantle and Slack are
fakes: an httpx transport over a dict of artifacts, and a socket that hands out envelopes."""
import asyncio
import json

import httpx

from agience_chorus.iris import slack_watch as sw

PERSON = "U-PERSON"
CONVERSATIONS = "conv-1"
REGISTRY = "reg-1"


def _registry(conversation="D-1", member=PERSON):
    return {
        REGISTRY: {"id": REGISTRY, "content_type": sw.COLLECTION_TYPE, "context": {}},
        "bind-1": {"id": "bind-1", "container_id": REGISTRY, "content_type": sw.BINDING_TYPE,
                   "context": {"channel": "slack", "conversation": conversation, "collection": CONVERSATIONS}},
        "link-1": {"id": "link-1", "container_id": REGISTRY, "content_type": sw.MEMBER_TYPE,
                   "context": {"channel": "slack", "member": member, "key": "key-person",
                               "sealed_key": {"to": "iris"}}},
    }


class FakeMantle:
    """Artifacts by id, with the routes the adapter uses, and the key each call carried."""

    def __init__(self):
        self.arts = {CONVERSATIONS: {"id": CONVERSATIONS, "content_type": sw.COLLECTION_TYPE, "context": {}},
                     **_registry()}
        self.keys, self.writes = set(), set()

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.keys.add(request.headers.get("authorization"))
        if request.method in ("POST", "PATCH"):
            self.writes.add(request.headers.get("authorization"))
        parts = request.url.path.strip("/").split("/")
        if request.method == "GET" and parts[-1] == "children":
            want = request.url.params.get("content_type")
            items = [a for a in self.arts.values() if a.get("container_id") == parts[1]
                     and (not want or a["content_type"] == want)]
            return httpx.Response(200, json={"items": items, "next_cursor": None})
        if request.method == "POST" and parts == ["artifacts"]:
            body = json.loads(request.content)
            a = dict(body, id="a%d" % len(self.arts))
            self.arts[a["id"]] = a
            return httpx.Response(201, json=a)
        if request.method == "GET":
            return httpx.Response(200, json=self.arts[parts[1]])
        if request.method == "PATCH":
            self.arts[parts[1]]["context"] = json.loads(request.content)["context"]
            return httpx.Response(200, json=self.arts[parts[1]])
        return httpx.Response(404)

    def messages(self):
        return [a for a in self.arts.values() if a["content_type"] == sw.MESSAGE_TYPE]


class Socket:
    """A connection that hands out frames, then ends; what is sent is kept."""

    def __init__(self, frames):
        self.frames, self.sent = [json.dumps(f) for f in frames], []

    def __aiter__(self):
        return self

    async def __anext__(self):
        if not self.frames:
            raise StopAsyncIteration
        return self.frames.pop(0)

    async def send(self, text):
        self.sent.append(json.loads(text))


def cfg():
    env = {"SLACK_REGISTRY_ID": REGISTRY, "SLACK_GRANT_KEY": "gk-adapter", "SLACK_SERVER_ID": "srv-slack",
           "SLACK_APP_TOKEN_ID": "sec-app", "MANTLE_URI": "http://mantle.test"}
    return sw.Config(lambda n: env.get(n, ""))


def dm(text, ts, **kw):
    return dict({"type": "message", "channel_type": "im", "channel": "D-1", "user": PERSON, "text": text, "ts": ts}, **kw)


def envelope(i, event):
    return {"envelope_id": "e%d" % i, "type": "events_api", "payload": {"event": event}}


def run(coro_of_store, mantle=None):
    mantle = mantle or FakeMantle()

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(mantle)) as client:
            return await coro_of_store(sw.Store(cfg(), client))
    return mantle, asyncio.run(go())


def listen(ws, now=lambda: 0.0):
    """serve_slack over the registry, a member's store made on the key their link holds."""
    async def go(store):
        released = []

        async def member_store(link):
            released.append(link["key"])
            return sw.Store(store.cfg, store.client, "gk-person")
        directory = await sw.Directory().read(store, now)
        await sw.serve_slack(ws, directory, store, member_store, emit=lambda line: None, now=now)
        return released
    return go


def test_a_message_lands_once_in_its_thread_collection_and_every_envelope_is_acknowledged():
    ws = Socket([envelope(1, dm("hello there\nsecond line", "10.1")),
                 envelope(2, dm("hello there\nsecond line", "10.1")),       # Slack delivers at least once
                 envelope(3, dm("and more", "10.2", thread_ts="10.1")),
                 envelope(4, dm("a new thread", "11.1"))])
    mantle, released = run(listen(ws))
    assert [s["envelope_id"] for s in ws.sent] == ["e1", "e2", "e3", "e4"]
    threads = [a for a in mantle.arts.values() if a.get("container_id") == CONVERSATIONS]
    assert sorted(a["context"]["thread"] for a in threads) == ["slack:D-1:10.1", "slack:D-1:11.1"]
    first = next(a for a in threads if a["context"]["thread"] == "slack:D-1:10.1")
    assert first["context"]["title"] == "hello there"
    msgs = mantle.messages()
    assert len(msgs) == 3, "the repeat of 10.1 is not written twice"
    in_first = [m for m in msgs if m["container_id"] == first["id"]]
    assert [m["context"]["external_id"] for m in in_first] == ["10.1", "10.2"]
    assert in_first[0]["content"] == "hello there\nsecond line"
    assert in_first[0]["context"]["from"] == PERSON and in_first[0]["context"]["channel"] == "slack"
    assert in_first[0]["context"]["inbound"] == {"channel": "slack", "via": "slack"}
    assert mantle.writes == {"Bearer gk-person"}, "every message is written on the member's own key"
    assert set(released) == {"key-person"}, "the member's key comes from the Key their link names"


def test_an_unlinked_sender_or_an_unbound_conversation_is_not_taken():
    ws = Socket([envelope(1, dm("hi", "1.1", user="U-OTHER")),
                 envelope(2, dm("hi", "1.2", channel="D-2")),
                 envelope(3, dm("hi", "1.3"))])
    mantle, _ = run(listen(ws))
    assert [s["envelope_id"] for s in ws.sent] == ["e1", "e2", "e3"], "each is still acknowledged"
    assert [m["context"]["external_id"] for m in mantle.messages()] == ["1.3"]


def test_a_binding_made_while_listening_is_heard_on_the_next_read_of_the_registry():
    mantle = FakeMantle()
    del mantle.arts["bind-1"]
    clock = [0.0]

    class BoundBeforeTheSecond(Socket):
        async def __anext__(self):
            frame = await super().__anext__()
            if json.loads(frame)["envelope_id"] == "e2":
                mantle.arts["bind-1"] = _registry()["bind-1"]
                clock[0] = sw.REREAD_S
            return frame
    ws = BoundBeforeTheSecond([envelope(1, dm("too soon", "1.1")), envelope(2, dm("now bound", "1.2"))])
    run(listen(ws, lambda: clock[0]), mantle)
    assert [m["context"]["external_id"] for m in mantle.messages()] == ["1.2"]


def test_a_person_s_message_is_heard_in_a_channel_too_and_the_app_s_own_posts_are_passed_over():
    assert sw.heard(dm("alarm", "1.2", bot_id="B1")) is None
    assert sw.heard(dm("gone", "1.3", subtype="message_deleted")) is None
    assert sw.heard(dict(dm("hi", "1.4"), channel_type="channel"))["channel"] == "D-1"
    edited = {"type": "message", "channel_type": "im", "channel": "D-1", "subtype": "message_changed", "ts": "2.9",
              "message": {"user": PERSON, "text": "hello 3", "ts": "2.0"}}
    assert sw.heard(edited) == {"channel": "D-1", "thread": "slack:D-1:2.0", "ts": "2.0", "text": "hello 3",
                                "user": PERSON, "direct": True}


def test_an_agent_s_reply_in_the_thread_is_posted_there_once_and_a_message_from_slack_never():
    posted = []

    async def send(tool, args):
        posted.append((tool, args))
        return {"content": [{"type": "text", "text": json.dumps({"ok": True, "ts": "10.9"})}]}

    async def go(store):
        said = sw.heard(dm("what's on today?", "10.1"))
        from_slack = await sw.take(store, said, CONVERSATIONS)
        thread = from_slack["container_id"]
        answer = await store.create(thread, sw.MESSAGE_TYPE,
                                    {"subject": "re", "from": "agent", "channel": "slack", "thread": "slack:D-1:10.1"},
                                    "Three things today.")
        ws = Socket([{"event": "artifact.created", "payload": {"artifact": {"id": a}}}
                     for a in (from_slack["id"], answer["id"], answer["id"])])
        await sw.serve_replies(ws, store, send, emit=lambda line: None)
        return answer["id"]

    mantle, answer = run(go)
    assert posted == [(sw.SEND_TOOL, {"channel_id": "D-1", "thread_ts": "10.1", "message": "Three things today."})]
    assert mantle.arts[answer]["context"]["external_id"] == "10.9", "the posted ts is kept, so it posts once"


def test_the_adapter_starts_only_when_turned_on_and_configured():
    assert sw.start(lambda n: "") is None
    assert sw.start(lambda n: {"SLACK_WATCH_ENABLED": "1"}.get(n, "")) is None, "half configured: not started"


def test_an_unlinked_person_writing_directly_is_sent_one_link_code_and_its_hash_is_kept():
    sent = []

    async def send(tool, args):
        sent.append(args)
        return {}

    async def go(store):
        directory = await sw.Directory().read(store)
        said = sw.heard(dm("hello", "5.1", user="U-NEW"))
        first = await sw.invite(store, directory, said, send, clock=lambda: 100.0)
        again = await sw.invite(store, directory, dict(said, ts="5.2"), send, clock=lambda: 200.0)
        in_channel = await sw.invite(store, directory, dict(said, user="U-NEW2", direct=False), send)
        later = await sw.invite(store, directory, dict(said, ts="5.3"), send, clock=lambda: 100.0 + sw.LINK_TTL_S)
        return first, again, in_channel, later

    mantle, got = run(go)
    assert got == (True, False, False, True), "one code while it is live, none in a channel, a new one once it expires"
    code = sent[0]["message"].rsplit(" ", 1)[-1]
    assert sent[0]["channel_id"] == "D-1" and len(code) >= 16
    pending = [a for a in mantle.arts.values() if a["content_type"] == sw.MEMBER_TYPE and a["context"].get("member") == "U-NEW"]
    assert pending[0]["context"]["code_hash"] == sw.code_hash(code)
    assert code not in json.dumps(mantle.arts), "the code itself is never stored"
    assert not any(a["context"].get("key") for a in pending), "a pending link routes nothing"


# -- the link: the member hands iris their Key's token sealed to it, with the code it sent them -----

def _pending(code="c0de-c0de-c0de-c0de", expires=1000.0):
    return {"id": "link-new", "container_id": REGISTRY, "content_type": sw.MEMBER_TYPE,
            "context": {"channel": "slack", "member": "U-NEW", "code_hash": sw.code_hash(code),
                        "expires": expires}}


def _opener(link):
    if link["key"] != "key-new" or link["sealed_key"] != {"to": "iris", "for": "key-new"}:
        raise LookupError("not sealed to iris for that Key")
    return "agk_key-new.secret"


def test_a_live_code_and_a_key_sealed_to_iris_link_the_member_and_spend_the_code():
    mantle = FakeMantle()
    mantle.arts["link-new"] = _pending()

    async def go(store):
        directory = await sw.Directory().read(store)
        made = await sw.link(store, directory, "c0de-c0de-c0de-c0de", "key-new",
                             {"to": "iris", "for": "key-new"}, opener=_opener, clock=lambda: 10.0)
        return made, (await sw.Directory().read(store)).route(sw.heard(dm("hi", "9.1", user="U-NEW")))
    mantle, (made, routed) = run(go, mantle)
    ctx = mantle.arts["link-new"]["context"]
    assert made["member"] == "U-NEW" and ctx["key"] == "key-new" and not ctx["code_hash"]
    assert ctx["channel"] == "slack" and ctx["member"] == "U-NEW", "the link keeps what it names"
    assert routed is not None and routed[1]["key"] == "key-new", "the linked member is heard"


def test_a_wrong_or_spent_code_or_a_copy_iris_cannot_open_links_nothing():
    for code, key, sealed, clock in (("wrong-wrong-wrong", "key-new", {"to": "iris", "for": "key-new"}, 10.0),
                                     ("c0de-c0de-c0de-c0de", "key-new", {"to": "iris", "for": "key-new"}, 2000.0),
                                     ("c0de-c0de-c0de-c0de", "key-other", {"to": "lumen"}, 10.0)):
        mantle = FakeMantle()
        mantle.arts["link-new"] = _pending()

        async def go(store, code=code, key=key, sealed=sealed, clock=clock):
            directory = await sw.Directory().read(store)
            try:
                await sw.link(store, directory, code, key, sealed, opener=_opener, clock=lambda: clock)
            except LookupError:
                return "refused"
        mantle, got = run(go, mantle)
        assert got == "refused" and "key" not in mantle.arts["link-new"]["context"]


def test_a_key_mantle_refuses_drops_the_link_so_the_next_message_starts_a_new_one():
    async def go(store):
        async def member_store(link):
            return sw.Store(store.cfg, store.client, "gk-revoked")
        directory = await sw.Directory().read(store)
        await sw.serve_slack(Socket([envelope(1, dm("hello", "7.1"))]), directory, store, member_store,
                             emit=lambda line: None)
        return directory.members

    class Refusing(FakeMantle):
        def __call__(self, request):
            if request.headers.get("authorization") == "Bearer gk-revoked":
                return httpx.Response(401)
            return super().__call__(request)
    mantle, members = run(go, Refusing())
    assert PERSON not in members and not mantle.arts["link-1"]["context"]["key"]


def test_iris_opens_a_member_s_token_only_from_a_copy_sealed_to_it_for_that_key(monkeypatch):
    from types import SimpleNamespace

    import pytest
    from cryptography.hazmat.primitives.asymmetric import rsa
    from prism.trust import sealing, service_identity
    own = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setattr(service_identity, "load_persona_identity",
                        lambda p: SimpleNamespace(private_key=own, kid="iris-1") if p == "iris" else None)
    token = "agk_key-new.s3cret-s3cret-s3cret-s3cret"
    sealed = sealing.seal(token.encode(), own.public_key(), kid="iris-1", context="key-new")
    assert sw.open_key({"key": "key-new", "sealed_key": sealed}) == token
    assert sw.open_key({"key": "key-new", "sealed_key": json.dumps(sealed)}) == token
    for link in ({"key": "key-other", "sealed_key": sealed},
                 {"key": "key-new", "sealed_key": sealing.seal(token.encode(), other.public_key(),
                                                               kid="iris-1", context="key-new")},
                 {"key": "key-new", "sealed_key": sealing.seal(b"agk_key-elsewhere.s3cret-s3cret-s3cret",
                                                               own.public_key(), kid="iris-1",
                                                               context="key-new")}):
        with pytest.raises(LookupError):
            sw.open_key(link)
