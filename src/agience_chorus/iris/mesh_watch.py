"""Iris's mesh radio bridge: a group's radio channel kept in Agience, and asked from the radio.

A bridge holds one radio (`Radio`) and one credential for a group's collection. Each message heard on
a channel is appended to that channel's stream artifact in the collection, a line naming its sender
and time, so the record syncs with the group's node and grants on the collection decide who reads it.
A message that is a command is answered on the channel from the collection, in one packet:

- ``find TERM``: the titles of the artifacts in the collection that match TERM.
- ``last N``: the channel's last N lines (5 when N is left out).
- ``note TEXT``: TEXT kept as a note artifact in the collection; the answer names it.

An answer longer than a packet (`PACKET_BYTES`) is cut to fit and ends with the id of the artifact
that holds the whole of it. The collection's instructions (Pharos architecture section 58) say what
the bridge does there.

The radio is an interface: `Radio` says what a bridge needs of one. A Meshtastic radio is
`mesh_radio.MeshtasticRadio`, which also runs the bridge; `SimRadio` stands in for one in tests, so
this module runs with no radio and no radio library.
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import AsyncIterator, List, Optional, Protocol

import httpx

#: The most bytes one answer takes: a mesh packet's text, with room for its framing.
PACKET_BYTES = 200
STREAM_TYPE = "text/plain"
NOTE_TYPE = "text/markdown"


@dataclass(frozen=True)
class Heard:
    """One message heard on a channel."""
    channel: str
    sender: str
    text: str
    at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


class Radio(Protocol):
    """What a bridge needs of a radio: what it hears, and a way to say something on a channel."""

    def heard(self) -> AsyncIterator[Heard]: ...

    async def say(self, channel: str, text: str) -> None: ...


class SimRadio:
    """A radio with no hardware: messages put in are heard, and what is said is kept."""

    def __init__(self) -> None:
        self._in: "asyncio.Queue[Optional[Heard]]" = asyncio.Queue()
        self.said: List[tuple] = []

    def put(self, message: Optional[Heard]) -> None:
        """Hear ``message``; None ends what the radio hears."""
        self._in.put_nowait(message)

    async def heard(self) -> AsyncIterator[Heard]:
        while (message := await self._in.get()) is not None:
            yield message

    async def say(self, channel: str, text: str) -> None:
        self.said.append((channel, text))


def fit(text: str, whole: Optional[str] = None) -> str:
    """``text`` as one packet: whole when it fits, else cut at a character and ending with the
    id of the artifact ``whole`` that holds all of it."""
    if len(text.encode("utf-8")) <= PACKET_BYTES:
        return text
    tail = f"... ({whole})" if whole else "..."
    room = PACKET_BYTES - len(tail.encode("utf-8"))
    cut = text.encode("utf-8")[:room].decode("utf-8", errors="ignore").rstrip()
    return cut + tail


class Record:
    """The group's collection in Mantle, read and written with the bridge's own credential."""

    def __init__(self, mantle: str, key: str, collection: str, client: httpx.AsyncClient):
        self.mantle, self.collection, self.client = mantle.rstrip("/"), collection, client
        self.headers = {"Authorization": f"Bearer {key}"}

    async def _json(self, method: str, path: str, **kw) -> dict:
        r = await self.client.request(method, f"{self.mantle}{path}", headers=self.headers, **kw)
        r.raise_for_status()
        return r.json() if r.content else {}

    async def stream(self, channel: str) -> str:
        """The channel's stream artifact in the collection, made on its first message: one per
        channel, by its identity."""
        made = await self._json("POST", "/artifacts", json={
            "container_id": self.collection, "content_type": STREAM_TYPE,
            "identity": f"mesh:{self.collection}:{channel}",
            "context": {"title": f"Radio channel {channel}", "channel": channel}})
        return str(made["id"])

    async def keep(self, stream: str, heard: Heard) -> None:
        line = f"{heard.at.isoformat(timespec='seconds')} {heard.sender}: {heard.text}"
        await self._json("POST", f"/artifacts/{stream}/segments", json={"text": line})

    async def last(self, stream: str, n: int) -> List[str]:
        content = (await self._json("GET", f"/artifacts/{stream}")).get("content") or ""
        return [line for line in str(content).splitlines() if line.strip()][-n:]

    async def find(self, term: str) -> List[dict]:
        found = await self._json("GET", "/core/search",
                                 params={"q": f"{term} collection_id:{self.collection}", "limit": 10})
        return list(found.get("items") or [])

    async def note(self, text: str, sender: str) -> str:
        made = await self._json("POST", "/artifacts", json={
            "container_id": self.collection, "content_type": NOTE_TYPE, "content": text,
            "context": {"title": text[:60], "from": sender}})
        return str(made["id"])


def _title(item: dict) -> str:
    ctx = item.get("context") if isinstance(item.get("context"), dict) else {}
    return str(ctx.get("title") or item.get("id") or "")


async def answer(record: Record, stream: str, heard: Heard) -> Optional[str]:
    """The one-packet answer to ``heard`` when it is a command, else None."""
    verb, _, rest = heard.text.strip().partition(" ")
    verb, rest = verb.lower(), rest.strip()
    if verb == "find" and rest:
        items = await record.find(rest)
        if not items:
            return fit(f"nothing found for {rest}")
        return fit("; ".join(_title(i) for i in items), str(items[0].get("id") or ""))
    if verb == "last":
        n = int(rest) if rest.isdigit() and int(rest) > 0 else 5
        return fit(" | ".join(await record.last(stream, n)) or "nothing yet", stream)
    if verb == "note" and rest:
        return fit(f"noted {await record.note(rest, heard.sender)}")
    return None


async def serve(radio: Radio, record: Record) -> None:
    """Keep every message the radio hears, and answer each command on its channel."""
    streams: dict = {}
    async for heard in radio.heard():
        if heard.channel not in streams:
            streams[heard.channel] = await record.stream(heard.channel)
        stream = streams[heard.channel]
        await record.keep(stream, heard)
        said = await answer(record, stream, heard)
        if said:
            await radio.say(heard.channel, said)
