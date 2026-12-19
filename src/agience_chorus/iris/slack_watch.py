"""Iris's Slack channel adapter: what linked people say in bound Slack conversations is held in Agience.

Configuration is artifacts in one registry collection (`SLACK_REGISTRY_ID`), not this process's
environment. A channel binding (`application/vnd.agience.channel-binding+json`) ties a Slack
conversation, a direct message or a channel, to the collection its messages go into. A channel member
(`application/vnd.agience.channel-member+json`) ties a Slack user to the key they minted for the
assistant (Pharos architecture 44, acting for a person in a channel): signed in as themselves, they
create a Key whose token Mantle answers sealed to iris's own key, and hand iris that sealed copy with
the one-time code it sent them on Slack (`link`, through iris's `link_channel` tool). Only iris opens it. A message is taken only from a
linked member in a bound conversation, and it is written on that member's own key, so it lands only
where they may write and an answer reaches only what they may read. Revoking or deleting the Key ends
it: the next use is refused and the link is dropped.

Each Slack thread is one collection inside the bound collection, and each message in it one message
artifact (`application/vnd.agience.message+json`) whose context names the channel, the thread and the
message's own Slack id. An agent learns of a message the way it learns of any change: a subscription
on the bound collection. Its reply is a message it writes in the same thread collection, and this
adapter posts it in the Slack thread, then records the posted message's Slack id on it, so a reply is
posted once.

The adapter's own credential is a grant key (`SLACK_GRANT_KEY`): read on the registry, read and update
on each bound collection (its binder grants them). The Slack MCP
server artifact (`SLACK_SERVER_ID`) holds the bot token, and replies go out through it (`call_server`,
the same guarded call as `use_server_tool`). The Socket Mode app token is the sealed secret
`SLACK_APP_TOKEN_ID`, released for Slack's connection endpoint only. Messages come in over Socket
Mode, since an MCP server is request and response and pushes no events.

Off by default, as astra's lead watcher is: `SLACK_WATCH_ENABLED` turns it on, on one host, since two
would write each message twice. It never fails the host's boot: every failure to reach Slack or
Mantle is a retry.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import secrets
import time
from typing import Any, Awaitable, Callable, Optional

import httpx

log = logging.getLogger("agience-server-iris.slack_watch")

MESSAGE_TYPE = "application/vnd.agience.message+json"
BINDING_TYPE = "application/vnd.agience.channel-binding+json"
MEMBER_TYPE = "application/vnd.agience.channel-member+json"
COLLECTION_TYPE = "application/vnd.agience.collection+json"
CHANNEL = "slack"
#: Where Socket Mode hands out a connection, the one endpoint the app token is released for.
CONNECT_URL = "https://slack.com/api/apps.connections.open"
#: The Slack MCP server's tool that posts a message, and its arguments.
SEND_TOOL = "slack_send_message"
#: Message subtypes that are no message from a person: the app's own, a deletion, a join or leave.
PASSED = frozenset({"bot_message", "message_deleted", "channel_join", "channel_leave", "message_replied"})
_CHANGE_EVENTS = ("artifact.created",)
_BACKOFF_START, _BACKOFF_MAX = 2.0, 60.0
#: The fewest seconds between two reads of the registry for a conversation or member it did not know.
REREAD_S = 30.0
#: How long a pending link's one-time code completes it.
LINK_TTL_S = 600.0
LINK_TEXT = ("To link your Slack account to Agience, create a Key in my.agience.ai for this assistant, "
             "sealed to iris, and enter this code when it asks, within ten minutes: %s")


def code_hash(code: str) -> str:
    """How a pending link holds its code: the sha256 of it. The code is 128 random bits, so the hash
    gives nothing to a reader of the registry."""
    return hashlib.sha256(code.strip().encode("utf-8")).hexdigest()
SUBJECT_MAX = 80


def _env(name: str) -> str:
    return (os.getenv(name, "") or "").strip()


def _mantle_uri() -> str:
    return (_env("MANTLE_URI") or "http://localhost:8081").rstrip("/")


class Config:
    """What the adapter needs, read once: the registry collection, its own grant key, the Slack server
    artifact and the app token's secret."""

    NAMES = ("SLACK_REGISTRY_ID", "SLACK_GRANT_KEY", "SLACK_SERVER_ID", "SLACK_APP_TOKEN_ID")

    def __init__(self, env: Callable[[str], str] = _env):
        self.registry, self.key, self.server, self.app_token = (env(n) for n in self.NAMES)
        self.mantle = (env("MANTLE_URI") or "http://localhost:8081").rstrip("/")

    def missing(self) -> list:
        return [n for n, v in zip(self.NAMES, (self.registry, self.key, self.server, self.app_token)) if not v]

    @property
    def headers(self) -> dict:
        return {"Authorization": "Bearer %s" % self.key}


def thread_of(channel: str, root: str) -> str:
    """The thread's name in a message's context: the channel, the Slack conversation and its root ts."""
    return "%s:%s:%s" % (CHANNEL, channel, root)


def heard(event: dict) -> Optional[dict]:
    """A person's message in a Socket Mode event, a direct message or one in a channel, as {channel,
    thread, ts, text, user}, else None. Whether it is taken is the registry's (`Directory`).

    A message Slack reports as changed carries its sender and text in `message`; the app's own posts,
    deletions, joins and leaves are passed over."""
    if event.get("type") != "message" or event.get("channel_type") not in ("im", "mpim", "channel", "group"):
        return None
    if event.get("bot_id") or event.get("subtype") in PASSED:
        return None
    msg = event.get("message") if isinstance(event.get("message"), dict) else event
    if msg.get("bot_id"):
        return None
    user = event.get("user") or msg.get("user")
    text = (msg.get("text") or "").strip()
    channel, ts = event.get("channel"), msg.get("ts") or event.get("ts")
    if not (user and channel and ts and text):
        return None
    root = msg.get("thread_ts") or event.get("thread_ts") or ts
    return {"channel": channel, "thread": thread_of(channel, root), "ts": ts, "text": text, "user": user,
            "direct": event.get("channel_type") == "im"}


class Store:
    """Artifacts in Mantle, read and written on one grant key: the adapter's own, or a member's."""

    def __init__(self, cfg: Config, client: httpx.AsyncClient, key: Optional[str] = None):
        self.cfg, self.client = cfg, client
        self.headers = {"Authorization": "Bearer %s" % key} if key else cfg.headers

    async def children(self, container_id: str, content_type: str) -> list:
        """Every artifact of content_type in the container, page by page."""
        found, cursor = [], None
        while True:
            params = {"content_type": content_type, **({"cursor": cursor} if cursor else {})}
            r = await self.client.get("%s/artifacts/%s/children" % (self.cfg.mantle, container_id),
                                      headers=self.headers, params=params)
            r.raise_for_status()
            body = r.json()
            items = body.get("items") if isinstance(body, dict) else body
            found += [a for a in (items or []) if isinstance(a, dict)]
            cursor = body.get("next_cursor") if isinstance(body, dict) else None
            if not cursor:
                return found

    async def create(self, container_id: str, content_type: str, context: dict, content: str = "") -> dict:
        r = await self.client.post("%s/artifacts" % self.cfg.mantle, headers=self.headers,
                                   json={"container_id": container_id, "content_type": content_type,
                                         "context": context, "content": content})
        r.raise_for_status()
        return r.json()

    async def read(self, artifact_id: str) -> dict:
        r = await self.client.get("%s/artifacts/%s" % (self.cfg.mantle, artifact_id), headers=self.headers)
        r.raise_for_status()
        return r.json()

    async def mark(self, artifact: dict, **context) -> None:
        r = await self.client.patch("%s/artifacts/%s" % (self.cfg.mantle, artifact["id"]), headers=self.headers,
                                    json={"context": dict(_context(artifact), **context)})
        r.raise_for_status()

    async def thread(self, collection: str, thread: str, subject: str) -> dict:
        """The thread's collection in the bound collection, made on its first message."""
        for a in await self.children(collection, COLLECTION_TYPE):
            if _context(a).get("thread") == thread:
                return a
        return await self.create(collection, COLLECTION_TYPE,
                                 {"title": subject, "channel": CHANNEL, "thread": thread})


class Directory:
    """The registry, read on the adapter's own key: each bound conversation's binding, and each linked
    member's link, both for this channel only."""

    def __init__(self, bindings: Optional[dict] = None, members: Optional[dict] = None):
        self.bindings, self.members, self.pending, self.read_at = bindings or {}, members or {}, {}, 0.0

    async def read(self, store: Store, now: Callable[[], float] = time.monotonic) -> "Directory":
        bindings, members, pending = {}, {}, {}
        for a in await store.children(store.cfg.registry, BINDING_TYPE):
            ctx = _context(a)
            if ctx.get("channel") == CHANNEL and ctx.get("conversation") and ctx.get("collection"):
                bindings[str(ctx["conversation"])] = dict(ctx, id=a.get("id"))
        for a in await store.children(store.cfg.registry, MEMBER_TYPE):
            ctx = _context(a)
            if ctx.get("channel") != CHANNEL or not ctx.get("member"):
                continue
            if ctx.get("key") and ctx.get("sealed_key"):
                members[str(ctx["member"])] = dict(ctx, id=a.get("id"))
            elif ctx.get("code_hash"):
                pending[str(ctx["member"])] = dict(ctx, id=a.get("id"))
        self.bindings, self.members, self.pending, self.read_at = bindings, members, pending, now()
        return self

    def route(self, said: dict) -> Optional[tuple]:
        """(binding, member link) for a message, else None: a bound conversation, a linked sender."""
        binding, member = self.bindings.get(said["channel"]), self.members.get(said["user"])
        return (binding, member) if binding and member else None


def _context(artifact: dict) -> dict:
    ctx = artifact.get("context")
    if isinstance(ctx, str):
        try:
            ctx = json.loads(ctx)
        except ValueError:
            ctx = {}
    return ctx if isinstance(ctx, dict) else {}


async def invite(store: Store, directory: Directory, said: dict, send, clock: Callable[[], float] = time.time) -> bool:
    """A person not yet linked who writes to the assistant directly is sent a one-time code once, and a
    pending link holding its hash is written in the registry; while that code is live, nothing more
    is sent. Whoever completes the link must hold the code, so no one links another person's account."""
    if not said.get("direct") or said["user"] in directory.members:
        return False
    live = directory.pending.get(said["user"])
    if live and float(live.get("expires") or 0) > clock():
        return False
    code = secrets.token_urlsafe(16)
    ctx = {"title": "Slack %s" % said["user"], "channel": CHANNEL, "member": said["user"],
           "code_hash": code_hash(code), "expires": clock() + LINK_TTL_S}
    made = await store.create(store.cfg.registry, MEMBER_TYPE, ctx)
    directory.pending[said["user"]] = dict(ctx, id=made.get("id"))
    await send(SEND_TOOL, {"channel_id": said["channel"], "thread_ts": said["ts"], "message": LINK_TEXT % code})
    return True


def _entry(held: dict) -> dict:
    """A directory entry (a link's context with its id) as the artifact `Store.mark` updates."""
    return {"id": held["id"], "context": {k: v for k, v in held.items() if k != "id"}}


def open_key(link: dict) -> str:
    """The member's key token, opened from the copy sealed to iris's own key, bound to the Key
    artifact it was issued for. Raises LookupError when iris holds no key of its own or the copy is
    not one sealed to it for that Key."""
    from prism.trust import sealing, service_identity
    own = service_identity.load_persona_identity("iris")
    if own is None or own.private_key is None:
        raise LookupError("iris holds no key of its own, so no member's key can be opened")
    sealed = link.get("sealed_key")
    if isinstance(sealed, str):
        sealed = json.loads(sealed)
    try:
        token = sealing.open_sealed(sealed or {}, own.private_key, kid=own.kid,
                                    context=str(link["key"])).decode("utf-8")
    except sealing.SealError as exc:
        raise LookupError("the link's key is not one sealed to iris: %s" % exc) from None
    named, dot, _ = token.partition(".")            # <prefix><root id>.<secret>
    if not dot or not named.endswith("_" + str(link["key"])):
        raise LookupError("the sealed token is not the named Key's")
    return token


async def link(store: Store, directory: Directory, code: str, key: str, sealed: dict,
               opener: Callable[[dict], str] = open_key, clock: Callable[[], float] = time.time) -> dict:
    """A pending link completed: `code` is a live one-time code sent to a member on Slack, and
    `sealed` opens, with iris's own key, to the token of Key `key`. The link then names the Key and
    holds the sealed copy; the code is spent. Raises LookupError, and changes nothing, otherwise."""
    want = code_hash(code)
    member, pending = next(((m, p) for m, p in directory.pending.items()
                            if secrets.compare_digest(str(p.get("code_hash") or ""), want)), (None, {}))
    if not pending or float(pending.get("expires") or 0) <= clock():
        raise LookupError("no live link code matches")
    linked = {"key": str(key), "sealed_key": sealed}
    opener(linked)
    await store.mark(_entry(pending), code_hash="", expires=0, **linked)
    directory.pending.pop(member, None)
    directory.members[member] = dict(pending, code_hash="", expires=0, **linked)
    return directory.members[member]


async def unlink(store: Store, directory: Directory, member: str) -> None:
    """A link whose key Mantle refused (revoked, deleted or archived) is dropped, so the member's
    next message to the assistant starts a new link."""
    held = directory.members.pop(member, None)
    if held:
        await store.mark(_entry(held), key="", sealed_key=None)


async def take(store: Store, said: dict, collection: str) -> Optional[dict]:
    """One message from Slack written as a message artifact in its thread's collection in
    `collection`, once: a message whose Slack id the thread already holds (Socket Mode delivers at
    least once) is left."""
    subject = said["text"].splitlines()[0][:SUBJECT_MAX]
    thread = await store.thread(collection, said["thread"], subject)
    for a in await store.children(thread["id"], MESSAGE_TYPE):
        if _context(a).get("external_id") == said["ts"]:
            return None
    return await store.create(thread["id"], MESSAGE_TYPE,
                              {"subject": subject, "from": said["user"], "channel": CHANNEL,
                               "thread": said["thread"], "external_id": said["ts"]}, said["text"])


async def reply(store: Store, artifact: dict, send: Callable[[str, dict], Awaitable[dict]]) -> Optional[str]:
    """A message an agent wrote in a Slack thread, posted there once, its Slack id recorded on it.

    Only a message with a Slack thread and no Slack id of its own is posted: one from Slack has its id,
    and one already posted has the id the post gave it."""
    ctx = _context(artifact)
    if artifact.get("content_type") != MESSAGE_TYPE or ctx.get("channel") != CHANNEL or ctx.get("external_id"):
        return None
    parts = str(ctx.get("thread") or "").split(":")
    text = artifact.get("content")
    if len(parts) != 3 or not isinstance(text, str) or not text.strip():
        return None
    _, channel, root = parts
    got = await send(SEND_TOOL, {"channel_id": channel, "thread_ts": root, "message": text})
    ts = _posted_ts(got)
    await store.mark(artifact, external_id=ts or "posted")
    return ts or "posted"


def _posted_ts(result: Any) -> Optional[str]:
    """The posted message's Slack ts, from the tool's structured result or its text, when it gives one."""
    if not isinstance(result, dict):
        return None
    found = result.get("structuredContent") or {}
    for item in result.get("content") or []:
        if isinstance(item, dict) and item.get("type") == "text":
            try:
                found = dict(json.loads(item.get("text") or "{}"), **found)
            except (ValueError, TypeError):
                pass
    if not isinstance(found, dict):
        return None
    ts = found.get("ts") or (found.get("message") or {}).get("ts")
    return str(ts) if ts else None


async def serve_slack(ws, directory: Directory, store: Store, member_store, emit=log.info,
                      now: Callable[[], float] = time.monotonic, send=None) -> None:
    """Each Socket Mode envelope acknowledged, and each message a linked member says in a bound
    conversation taken on their own key (`member_store(link)`), until Slack asks for a fresh
    connection or closes this one. A message the registry does not route reads it again, at most
    once each REREAD_S, so a new binding or link is heard without a restart."""
    async for raw in ws:
        try:
            env = json.loads(raw)
        except (TypeError, ValueError):
            continue
        if env.get("envelope_id"):
            await ws.send(json.dumps({"envelope_id": env["envelope_id"]}))
        if env.get("type") == "disconnect":
            return
        if env.get("type") != "events_api":
            continue
        said = heard((env.get("payload") or {}).get("event") or {})
        if said is None:
            continue
        try:
            routed = directory.route(said)
            if routed is None and now() - directory.read_at >= REREAD_S:
                routed = (await directory.read(store, now)).route(said)
            if routed is None:
                if send is not None and await invite(store, directory, said, send):
                    emit("slack_watch: a link code sent to %s" % said["user"])
                continue
            binding, member = routed
            try:
                made = await take(await member_store(member), said, str(binding["collection"]))
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code in (401, 403):
                    await unlink(store, directory, said["user"])
                    emit("slack_watch: %s's key was refused, so their link is dropped" % said["user"])
                raise
        except (httpx.HTTPError, KeyError, ValueError, LookupError) as exc:
            log.warning("slack_watch: a message was not written (%s)", exc)
            continue
        if made is not None:
            emit("slack_watch: message %s in %s" % (made.get("id"), said["thread"]))


async def serve_replies(ws, store: Store, send, emit=log.info) -> None:
    """Each message created in Conversations read, and each agent's reply in a Slack thread posted."""
    async for raw in ws:
        try:
            msg = json.loads(raw)
        except (TypeError, ValueError):
            continue
        if msg.get("event") not in _CHANGE_EVENTS:
            continue
        payload = msg.get("payload") or {}
        art = payload.get("artifact") if isinstance(payload.get("artifact"), dict) else payload
        if not isinstance(art, dict) or art.get("content_type") not in (None, MESSAGE_TYPE) or not art.get("id"):
            continue
        try:
            posted = await reply(store, await store.read(str(art["id"])), send)
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            log.warning("slack_watch: a reply was not posted (%s)", exc)
            continue
        if posted:
            emit("slack_watch: reply %s posted as %s" % (art["id"], posted))


def _ws_url(mantle: str) -> str:
    for http, ws in (("https://", "wss://"), ("http://", "ws://")):
        if mantle.startswith(http):
            return ws + mantle[len(http):] + "/events"
    return mantle + "/events"


async def _loop(name: str, session: Callable[[], Awaitable[None]]) -> None:
    delay = _BACKOFF_START
    while True:
        try:
            await session()
            delay = _BACKOFF_START
        except asyncio.CancelledError:
            log.info("slack_watch: %s stopped", name)
            raise
        except Exception as exc:  # noqa: BLE001 — any failure is a retry, never a crash
            log.warning("slack_watch: %s ended (%s: %s); again in %.0fs", name, type(exc).__name__, exc, delay)
        await asyncio.sleep(delay)
        delay = min(delay * 1.5, _BACKOFF_MAX)


async def run(cfg: Config) -> None:
    """Slack's socket in, and Mantle's change feed out for each bound collection, each session
    reconnecting on its own. A member's key is opened from its link with iris's own key."""
    import websockets

    from agience_chorus.iris import server as iris

    async def send(tool: str, arguments: dict) -> dict:
        got = json.loads(await iris.call_server(cfg.headers, cfg.server, "tools/call",
                                                {"name": tool, "arguments": arguments}))
        if "error" in got:
            raise ValueError(got["error"])
        return got.get("result") or {}

    async def slack() -> None:
        async with httpx.AsyncClient(timeout=20) as client:
            async def member_store(link: dict) -> Store:
                return Store(cfg, client, open_key(link))

            own = Store(cfg, client)
            directory = await Directory().read(own)
            token = await iris._fetch_secret_material(client, cfg.app_token, cfg.server, cfg.headers,
                                                      endpoint=CONNECT_URL)
            r = await client.post(CONNECT_URL, headers={"Authorization": "Bearer %s" % token})
            r.raise_for_status()
            url = (r.json() or {}).get("url")
            if not url:
                raise ValueError("Slack gave no Socket Mode url: %s" % (r.json() or {}).get("error"))
            async with websockets.connect(url) as ws:
                await serve_slack(ws, directory, own, member_store, send=send)

    async def feed() -> None:
        async with httpx.AsyncClient(timeout=20) as client:
            own = Store(cfg, client)
            bound = sorted({str(b["collection"]) for b in (await Directory().read(own)).bindings.values()})
            if not bound:
                await asyncio.sleep(REREAD_S)          # nothing bound yet: read the registry again
                return
            async with websockets.connect(_ws_url(cfg.mantle), additional_headers=cfg.headers) as ws:
                for collection in bound:
                    await ws.send(json.dumps({"op": "subscribe", "id": "iris-slack-%s" % collection,
                                              "filter": {"container_id": collection,
                                                         "content_type": MESSAGE_TYPE,
                                                         "event_names": list(_CHANGE_EVENTS)}}))
                await serve_replies(ws, own, send)

    await asyncio.gather(_loop("slack", slack), _loop("feed", feed))


def start(env: Callable[[str], str] = _env) -> Optional[Any]:
    """Start the adapter when it is turned on and configured: the task, else None."""
    if env("SLACK_WATCH_ENABLED").lower() not in ("1", "true", "yes", "on"):
        return None
    cfg = Config(env)
    if cfg.missing():
        log.warning("slack_watch: enabled but not configured (%s), not starting", ", ".join(cfg.missing()))
        return None
    log.info("slack_watch: starting for registry %s", cfg.registry)
    return asyncio.create_task(run(cfg))
