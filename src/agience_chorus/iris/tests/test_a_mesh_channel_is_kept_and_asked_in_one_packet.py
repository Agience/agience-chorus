"""A group's radio channel is kept in its collection, and asked from the radio in one packet.

Each message heard is appended to the channel's stream artifact in the collection, naming its
sender. ``find`` and ``last`` are answered from the collection, ``note`` keeps a note there, and
every answer fits one packet, a longer one cut and ending with the id of what holds it. No radio
hardware: a simulated radio and a stand-in Mantle.
"""
from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timezone

import httpx

from agience_chorus.iris import mesh_watch as mw

COLLECTION = "c-group"


class FakeMantle:
    """The routes the bridge calls, holding artifacts in memory, on one credential."""

    def __init__(self) -> None:
        self.artifacts: dict = {}
        self.keys: set = set()

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.keys.add(request.headers.get("Authorization"))
        path, body = request.url.path, json.loads(request.content or b"{}")
        if request.method == "POST" and path == "/artifacts":
            aid = body.get("identity") or str(uuid.uuid4())
            held = self.artifacts.setdefault(aid, {"id": aid, "content": "", **body})
            if "content" in body and not body.get("identity"):
                held["content"] = body["content"]
            return httpx.Response(201, json=held)
        if request.method == "POST" and path.endswith("/segments"):
            held = self.artifacts[path.split("/")[2]]
            held["content"] = (held["content"] + "\n" + body["text"]).strip()
            return httpx.Response(201, json=held)
        if request.method == "GET" and path == "/core/search":
            term = request.url.params["q"].split(" collection_id:")[0].lower()
            items = [a for a in self.artifacts.values()
                     if term in json.dumps(a).lower() and a.get("container_id") == COLLECTION]
            return httpx.Response(200, json={"items": items})
        if request.method == "GET" and path.startswith("/artifacts/"):
            return httpx.Response(200, json=self.artifacts[path.split("/")[2]])
        return httpx.Response(404)


def _run(messages):
    mantle, radio = FakeMantle(), mw.SimRadio()

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(mantle)) as client:
            record = mw.Record("http://node", "agk_key", COLLECTION, client)
            for m in [*messages, None]:
                radio.put(m)
            await mw.serve(radio, record)
    asyncio.run(go())
    return mantle, radio


def _heard(text, sender="!a1b2", channel="LongFast"):
    return mw.Heard(channel, sender, text, datetime(2026, 12, 16, 20, 0, tzinfo=timezone.utc))


def test_each_message_is_appended_to_the_channel_s_stream_in_the_collection():
    mantle, radio = _run([_heard("water at the north trail"), _heard("ok", sender="!c3d4")])
    streams = [a for a in mantle.artifacts.values() if a["content_type"] == mw.STREAM_TYPE]
    assert len(streams) == 1 and streams[0]["container_id"] == COLLECTION
    assert streams[0]["content"].splitlines() == [
        "2026-12-16T20:00:00+00:00 !a1b2: water at the north trail",
        "2026-12-16T20:00:00+00:00 !c3d4: ok"]
    assert mantle.keys == {"Bearer agk_key"} and radio.said == []


def test_find_last_and_note_are_answered_on_the_channel_in_one_packet():
    _, radio = _run([_heard("note meet at the ranger station at noon"),
                     _heard("find ranger"), _heard("last 2")])
    said = [text for _, text in radio.said]
    assert said[0].startswith("noted ")
    assert "meet at the ranger station" in said[1]
    assert "find ranger" in said[2] and said[2].count("|") == 1
    assert all(len(s.encode("utf-8")) <= mw.PACKET_BYTES for s in said)


def test_a_long_answer_is_cut_to_a_packet_and_names_what_holds_it():
    long = "x" * 400
    _, radio = _run([_heard(long), _heard("last 2")])
    (_, said), = radio.said
    assert len(said.encode("utf-8")) <= mw.PACKET_BYTES
    assert said.endswith(f"... (mesh:{COLLECTION}:LongFast)")
    assert mw.fit("short") == "short"
