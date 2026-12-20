"""Iris's channel adapters' common core: what people say in bound conversations on a chat service is
held in Agience. Each service is a `Channel` (Slack in `slack_watch`, Telegram in `telegram_watch`)
that brings its own intake and its own way to post; the rest is here.

Configuration is artifacts in one registry collection (`<NAME>_REGISTRY_ID`), not this process's
environment. A channel binding (`application/vnd.agience.channel-binding+json`) ties a conversation
to the collection its messages go into. A channel member (`application/vnd.agience.channel-member+json`)
ties a person on the service to the key they minted for the assistant (Pharos architecture 44, acting
for a person in a channel): signed in as themselves, they create a Key whose token Mantle answers
sealed to iris's own key, and hand iris that sealed copy with the one-time code it sent them
(`link`, through iris's `link_channel` tool). Only iris opens it. A linked member's message is
written on that member's own key, so it lands only where they may write. Revoking or deleting the
Key ends it: the next use is refused and the link is dropped.

A binding marked `open` (a public group) also takes a message from anyone with no link. It is written
on the key the binding names, sealed to iris as a member's is, which only adds to the binding's
collection: straight into that collection, marked `context.inbound.sender` with who said it, so
every reader treats it as outside text. Each poster in an open conversation is held to `Gate`.

An open binding that names an answer key (`answer_key`, `sealed_answer_key`) answers every message
taken there, from a linked member or not, on that key alone (`answer`): what it reaches is what its
grants reach, never the sender's. Its answer is a message in the thread, which `reply` posts.

Each thread is one collection inside the bound collection, and each message in it one message
artifact (`application/vnd.agience.message+json`) whose context names the channel, the thread and the
message's own id on the service. An agent learns of a message through a subscription on the bound
collection. Its reply is a message it writes in the bound collection, naming the thread; the adapter
posts it there, then records the posted message's id on it, so a reply is posted once.

A binding may name an `outbox` collection: each message in it is an update the bot posts to the
conversation itself, once (`announce`). An update joins the outbox only when the operator approves the
Inbox item that proposes it, whose action is the outbox's `add` run on the approver's own credential,
so the outbox holds only what someone who may update it approved.

The adapter's own credential is a grant key (`<NAME>_GRANT_KEY`): read on the registry, read and
update on each bound collection. Off by default: `<NAME>_WATCH_ENABLED` turns it on, on one host,
since two would write each message twice. It never fails the host's boot: every failure to reach the
service or Mantle is a retry.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import re
import secrets
import time
from typing import Any, Awaitable, Callable, Optional

import httpx

log = logging.getLogger("agience-server-iris.channel_watch")

MESSAGE_TYPE = "application/vnd.agience.message+json"
BINDING_TYPE = "application/vnd.agience.channel-binding+json"
MEMBER_TYPE = "application/vnd.agience.channel-member+json"
COLLECTION_TYPE = "application/vnd.agience.collection+json"
_CHANGE_EVENTS = ("artifact.created",)
_BACKOFF_START, _BACKOFF_MAX = 2.0, 60.0
#: The fewest seconds between two reads of the registry for a conversation or member it did not know.
REREAD_S = 30.0
#: How long a pending link's one-time code completes it.
LINK_TTL_S = 600.0
SUBJECT_MAX = 80
#: What one poster in an open conversation may add: no message over TEXT_MAX characters, at most
#: RATE_N messages in RATE_S seconds, and no text they already sent in that window.
TEXT_MAX, RATE_N, RATE_S = 4000, 5, 60.0
NO_MATCH = "no live link code matches"
#: How many recalled artifacts an answer quotes, how much of each, and the answer when none is.
ANSWER_HITS, EXCERPT_MAX, DONT_KNOW = 3, 300, "I don't know."

Send = Callable[[str, dict], Awaitable[Any]]


def code_hash(code: str) -> str:
    """How a pending link holds its code: the sha256 of it. The code is 128 random bits, so the hash
    gives nothing to a reader of the registry."""
    return hashlib.sha256(code.strip().encode("utf-8")).hexdigest()


def _env(name: str) -> str:
    return (os.getenv(name, "") or "").strip()


class Channel:
    """One chat service, configured once: the registry collection, the adapter's own grant key, the
    card that names the service's credential, and that credential's secret. A service sets NAME and
    LINK_TEXT, and SECRET, the setting that names the credential's secret, and brings `opened` (its
    send), `listen` (its intake) and `post`."""

    NAME, SECRET, LINK_TEXT = "", "", "%s"

    def __init__(self, env: Callable[[str], str] = _env):
        self.names = ["%s_%s" % (self.NAME.upper(), n) for n in ("REGISTRY_ID", "GRANT_KEY", "SERVER_ID")]
        self.names.append(self.SECRET)
        self.registry, self.key, self.server, self.secret = (env(n) for n in self.names)
        self.mantle = (env("MANTLE_URI") or "http://localhost:8081").rstrip("/")

    def missing(self) -> list:
        return [n for n, v in zip(self.names, (self.registry, self.key, self.server, self.secret)) if not v]

    @property
    def headers(self) -> dict:
        return {"Authorization": "Bearer %s" % self.key}

    async def opened(self, client: httpx.AsyncClient) -> Send:
        """The service's call, `send(method, arguments)`, its credential released for its host only."""
        raise NotImplementedError

    async def listen(self, client: httpx.AsyncClient, directory: "Directory", own: "Store",
                     member_store, send: Send) -> None:
        """The service's messages heard (`hear`) until its connection ends."""
        raise NotImplementedError

    async def post(self, send: Send, conversation: str, root: Optional[str], text: str) -> Optional[str]:
        """`text` posted in `conversation`, in reply to message `root` when one is given: the posted
        message's id, when the service gives one."""
        raise NotImplementedError

    async def run(self) -> None:
        """The intake, and Mantle's change feed for each bound collection, each reconnecting on its own.
        A member's key is opened from its link with iris's own key."""
        import websockets

        async def intake() -> None:
            async with httpx.AsyncClient(timeout=20) as client:
                async def member_store(link: dict) -> Store:
                    return Store(self, client, open_key(link))
                own = Store(self, client)
                directory = await Directory().read(own)
                await self.listen(client, directory, own, member_store, await self.opened(client))

        async def feed() -> None:
            async with httpx.AsyncClient(timeout=20) as client:
                own = Store(self, client)
                bindings = (await Directory().read(own)).bindings.values()
                outboxes = {str(b["outbox"]): b for b in bindings if b.get("outbox")}
                bound = sorted({str(b["collection"]) for b in bindings} | set(outboxes))
                if not bound:
                    await asyncio.sleep(REREAD_S)          # nothing bound yet: read the registry again
                    return
                send = await self.opened(client)
                async with websockets.connect(_ws_url(self.mantle), additional_headers=self.headers) as ws:
                    for collection in bound:
                        await ws.send(json.dumps({"op": "subscribe", "id": "iris-%s-%s" % (self.NAME, collection),
                                                  "filter": {"container_id": collection,
                                                             "content_type": MESSAGE_TYPE,
                                                             "event_names": list(_CHANGE_EVENTS)}}))
                    for binding in outboxes.values():     # what was approved while this was away
                        await announce(own, binding, send)
                    await serve_replies(ws, own, send, outboxes=outboxes)

        await asyncio.gather(_loop(self.NAME, intake), _loop("%s feed" % self.NAME, feed))


def thread_of(name: str, conversation: str, root: str) -> str:
    """The thread's name in a message's context: the service, the conversation and its root message."""
    return "%s:%s:%s" % (name, conversation, root)


class Store:
    """Artifacts in Mantle, read and written on one grant key: the adapter's own, or a writer's."""

    def __init__(self, cfg: Channel, client: httpx.AsyncClient, key: Optional[str] = None):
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
                                 {"title": subject, "channel": self.cfg.NAME, "thread": thread})


class Gate:
    """Each poster's recent messages in open conversations, held to TEXT_MAX, RATE_N and RATE_S."""

    def __init__(self):
        self.seen: dict = {}

    def admits(self, said: dict, now: float) -> bool:
        if len(said["text"]) > TEXT_MAX:
            return False
        digest = hashlib.sha256(said["text"].encode("utf-8")).hexdigest()
        recent = [(t, d) for t, d in self.seen.get(said["user"], ()) if now - t < RATE_S]
        admitted = len(recent) < RATE_N and all(d != digest for _, d in recent)
        self.seen[said["user"]] = recent + [(now, digest)] * admitted
        return admitted


class Directory:
    """The registry, read on the adapter's own key: each bound conversation's binding, and each linked
    member's link, both for this channel only."""

    def __init__(self, bindings: Optional[dict] = None, members: Optional[dict] = None):
        self.bindings, self.members, self.pending, self.read_at = bindings or {}, members or {}, {}, 0.0
        self.gate = Gate()

    async def read(self, store: Store, now: Callable[[], float] = time.monotonic) -> "Directory":
        bindings, members, pending, name = {}, {}, {}, store.cfg.NAME
        for a in await store.children(store.cfg.registry, BINDING_TYPE):
            ctx = _context(a)
            if ctx.get("channel") == name and ctx.get("conversation") and ctx.get("collection"):
                bindings[str(ctx["conversation"])] = dict(ctx, id=a.get("id"))
        for a in await store.children(store.cfg.registry, MEMBER_TYPE):
            ctx = _context(a)
            if ctx.get("channel") != name or not ctx.get("member"):
                continue
            if ctx.get("key") and ctx.get("sealed_key"):
                members[str(ctx["member"])] = dict(ctx, id=a.get("id"))
            elif ctx.get("code_hash"):
                pending[str(ctx["member"])] = dict(ctx, id=a.get("id"))
        self.bindings, self.members, self.pending, self.read_at = bindings, members, pending, now()
        return self

    def route(self, said: dict) -> Optional[tuple]:
        """(binding, writer) for a message in a bound conversation, else None. The writer is the
        sender's link, or in an open conversation the binding itself for a sender with none."""
        binding = self.bindings.get(said["channel"])
        if not binding:
            return None
        writer = self.members.get(said["user"])
        if writer is None and binding.get("open") and binding.get("key") and binding.get("sealed_key"):
            writer = binding
        return (binding, writer) if writer else None


def _context(artifact: dict) -> dict:
    ctx = artifact.get("context")
    if isinstance(ctx, str):
        try:
            ctx = json.loads(ctx)
        except ValueError:
            ctx = {}
    return ctx if isinstance(ctx, dict) else {}


async def invite(store: Store, directory: Directory, said: dict, send: Send,
                 clock: Callable[[], float] = time.time) -> bool:
    """A person not yet linked who writes to the assistant directly is sent a one-time code once, and a
    pending link holding its hash is written in the registry; while that code is live, nothing more
    is sent. Whoever completes the link must hold the code, so no one links another person's account."""
    if not said.get("direct") or said["user"] in directory.members:
        return False
    live = directory.pending.get(said["user"])
    if live and float(live.get("expires") or 0) > clock():
        return False
    code, name = secrets.token_urlsafe(16), store.cfg.NAME
    ctx = {"title": "%s %s" % (name.title(), said["user"]), "channel": name, "member": said["user"],
           "code_hash": code_hash(code), "expires": clock() + LINK_TTL_S}
    made = await store.create(store.cfg.registry, MEMBER_TYPE, ctx)
    directory.pending[said["user"]] = dict(ctx, id=made.get("id"))
    await store.cfg.post(send, said["channel"], said["ts"], store.cfg.LINK_TEXT % code)
    return True


def _entry(held: dict) -> dict:
    """A directory entry (a link's context with its id) as the artifact `Store.mark` updates."""
    return {"id": held["id"], "context": {k: v for k, v in held.items() if k != "id"}}


def open_key(link: dict) -> str:
    """The writer's key token, opened from the copy sealed to iris's own key, bound to the Key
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
    """A pending link completed: `code` is a live one-time code sent to a member, and `sealed` opens,
    with iris's own key, to the token of Key `key`. The link then names the Key and holds the sealed
    copy; the code is spent. Raises LookupError, and changes nothing, otherwise."""
    want = code_hash(code)
    member, pending = next(((m, p) for m, p in directory.pending.items()
                            if secrets.compare_digest(str(p.get("code_hash") or ""), want)), (None, {}))
    if not pending or float(pending.get("expires") or 0) <= clock():
        raise LookupError(NO_MATCH)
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


async def take(store: Store, said: dict, collection: str, outside: bool = False) -> Optional[dict]:
    """One message written as a message artifact in its thread's collection in `collection`, once: a
    message whose id the thread already holds (a service may deliver it twice) is left.

    `outside` is a sender with no link in an open conversation: the key only adds, so the message
    goes straight into `collection`, unread, marked with who said it."""
    name, subject = store.cfg.NAME, said["text"].splitlines()[0][:SUBJECT_MAX]
    ctx = {"subject": subject, "from": said["user"], "channel": name, "inbound": {"channel": name, "via": name},
           "thread": said["thread"], "external_id": said["ts"]}
    if outside:
        ctx["inbound"]["sender"] = said["user"]
        return await store.create(collection, MESSAGE_TYPE, ctx, said["text"])
    thread = await store.thread(collection, said["thread"], subject)
    for a in await store.children(thread["id"], MESSAGE_TYPE):
        if _context(a).get("external_id") == said["ts"]:
            return None
    return await store.create(thread["id"], MESSAGE_TYPE, ctx, said["text"])


async def hear(said: dict, directory: Directory, store: Store, member_store, emit=log.info,
               now: Callable[[], float] = time.monotonic, send: Optional[Send] = None) -> Optional[dict]:
    """One message heard on the service, taken on its writer's key (`member_store(link)`) when the
    registry routes it. A message it does not route reads the registry again, at most once each
    REREAD_S, so a new binding or link is heard without a restart; else an unlinked person writing
    directly is invited to link. A writer's key Mantle refuses drops that member's link."""
    name = store.cfg.NAME
    try:
        routed = directory.route(said)
        if routed is None and now() - directory.read_at >= REREAD_S:
            routed = (await directory.read(store, now)).route(said)
        if routed is None:
            if send is not None and await invite(store, directory, said, send):
                emit("%s_watch: a link code sent to %s" % (name, said["user"]))
            return None
        binding, writer = routed
        if binding.get("open") and not directory.gate.admits(said, now()):
            emit("%s_watch: a message from %s passed over by the limits" % (name, said["user"]))
            return None
        try:
            made = await take(await member_store(writer), said, str(binding["collection"]), writer is binding)
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code in (401, 403) and writer is not binding:
                await unlink(store, directory, said["user"])
                emit("%s_watch: %s's key was refused, so their link is dropped" % (name, said["user"]))
            raise
    except (httpx.HTTPError, KeyError, ValueError, LookupError) as exc:
        log.warning("%s_watch: a message was not written (%s)", name, exc)
        return None
    if made is not None:
        emit("%s_watch: message %s in %s" % (name, made.get("id"), said["thread"]))
        if binding.get("open") and binding.get("answer_key") and binding.get("sealed_answer_key"):
            try:
                reader = await member_store({"key": binding["answer_key"], "sealed_key": binding["sealed_answer_key"]})
                await answer(reader, store, said, binding)
            except (httpx.HTTPError, KeyError, ValueError, LookupError) as exc:
                log.warning("%s_watch: a message was not answered (%s)", name, exc)
    return made


async def answer(reader: Store, writer: Store, said: dict, binding: dict) -> dict:
    """The answer to a message, written in its thread on `writer` for `reply` to post. It is read on
    `reader` only: Mantle recalls the message's words in the binding's `public` collections, and each
    of the first ANSWER_HITS is quoted briefly with the title and id of the artifact it came from;
    nothing recalled is DONT_KNOW. The message is only ever a query, so nothing it asks is done."""
    words, hits = " ".join(re.findall(r"\w+", said["text"]))[:500], []
    if words and binding.get("public"):
        r = await reader.client.post("%s/artifacts/recall" % reader.cfg.mantle, headers=reader.headers,
                                     json={"query_text": words, "scope": [str(c) for c in binding["public"]]})
        r.raise_for_status()
        hits = [h for h in (r.json() or {}).get("hits") or [] if isinstance(h, dict) and h.get("id")]
    quoted = ["%s (%s, %s)" % (" ".join(str(h.get("content") or h.get("description") or "").split())[:EXCERPT_MAX],
                               h.get("title") or "untitled", h["id"]) for h in hits[:ANSWER_HITS]]
    name = writer.cfg.NAME
    return await writer.create(str(binding["collection"]), MESSAGE_TYPE,
                               {"subject": said["text"].splitlines()[0][:SUBJECT_MAX], "from": "agent",
                                "channel": name, "thread": said["thread"]}, "\n\n".join(quoted) or DONT_KNOW)


async def reply(store: Store, artifact: dict, send: Send) -> Optional[str]:
    """A message an agent wrote in a thread of this channel, posted there once, its posted id recorded
    on it. Only a message with a thread and no id of its own is posted: one from the service has its
    id, and one already posted has the id the post gave it."""
    ctx = _context(artifact)
    if artifact.get("content_type") != MESSAGE_TYPE or ctx.get("channel") != store.cfg.NAME or ctx.get("external_id"):
        return None
    parts = str(ctx.get("thread") or "").split(":")
    text = artifact.get("content")
    if len(parts) != 3 or not isinstance(text, str) or not text.strip():
        return None
    posted = await store.cfg.post(send, parts[1], parts[2], text) or "posted"
    await store.mark(artifact, external_id=posted)
    return posted


async def announce(store: Store, binding: dict, send: Send) -> list:
    """Each update in the binding's outbox not yet posted, posted to its conversation from the bot
    itself and its posted id recorded on it, so a restart posts nothing twice: the ids posted."""
    posted = []
    for a in await store.children(str(binding["outbox"]), MESSAGE_TYPE):
        text = a.get("content")
        if _context(a).get("external_id") or not isinstance(text, str) or not text.strip():
            continue
        posted.append(await store.cfg.post(send, str(binding["conversation"]), None, text) or "posted")
        await store.mark(a, external_id=posted[-1])
    return posted


async def serve_replies(ws, store: Store, send: Send, emit=log.info, outboxes: Optional[dict] = None) -> None:
    """Each message created in a bound collection read, and each agent's reply in a thread posted;
    a message in an outbox (`outboxes`, by collection id) has the binding's updates announced."""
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
            if str(art.get("container_id")) in (outboxes or {}):
                for posted in await announce(store, outboxes[str(art["container_id"])], send):
                    emit("%s_watch: update posted as %s" % (store.cfg.NAME, posted))
                continue
            posted = await reply(store, await store.read(str(art["id"])), send)
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            log.warning("%s_watch: a reply was not posted (%s)", store.cfg.NAME, exc)
            continue
        if posted:
            emit("%s_watch: reply %s posted as %s" % (store.cfg.NAME, art["id"], posted))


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
            log.info("channel_watch: %s stopped", name)
            raise
        except Exception as exc:  # noqa: BLE001 — any failure is a retry, never a crash
            log.warning("channel_watch: %s ended (%s: %s); again in %.0fs", name, type(exc).__name__, exc, delay)
        await asyncio.sleep(delay)
        delay = min(delay * 1.5, _BACKOFF_MAX)


def start(channel: type, env: Callable[[str], str] = _env) -> Optional[Any]:
    """A channel's adapter started when it is turned on (`<NAME>_WATCH_ENABLED`) and configured: the
    task, else None."""
    if env("%s_WATCH_ENABLED" % channel.NAME.upper()).lower() not in ("1", "true", "yes", "on"):
        return None
    cfg = channel(env)
    if cfg.missing():
        log.warning("%s_watch: enabled but not configured (%s), not starting", cfg.NAME, ", ".join(cfg.missing()))
        return None
    log.info("%s_watch: starting for registry %s", cfg.NAME, cfg.registry)
    return asyncio.create_task(cfg.run())
