"""Iris's Slack channel adapter: what linked people say in bound Slack conversations is held in Agience.

The registry, links, threads and replies are the channel core's (`channel_watch`); this is Slack's
intake and send. A binding's conversation is a Slack direct message or channel, a thread's root is
its first message's ts, and a member is a Slack user id. Settings are `SLACK_REGISTRY_ID`,
`SLACK_GRANT_KEY`, `SLACK_SERVER_ID` and `SLACK_APP_TOKEN_ID`, on when `SLACK_WATCH_ENABLED`.

The Slack MCP server artifact (`SLACK_SERVER_ID`) holds the bot token, and replies go out through it
(`call_server`, the same guarded call as `use_server_tool`). The Socket Mode app token is the sealed
secret `SLACK_APP_TOKEN_ID`, released for Slack's connection endpoint only. Messages come in over
Socket Mode, since an MCP server is request and response and pushes no events.
"""
from __future__ import annotations

import json
import logging
import time
from typing import Any, Callable, Optional

import httpx

from agience_chorus.iris import channel_watch
from agience_chorus.iris.channel_watch import (  # noqa: F401 — the core, named here for Slack's callers
    BINDING_TYPE, COLLECTION_TYPE, LINK_TTL_S, MEMBER_TYPE, MESSAGE_TYPE, REREAD_S, Channel, Directory, Store,
    _env, code_hash, hear, invite, link, open_key, reply, serve_replies, take, thread_of, unlink)

log = logging.getLogger("agience-server-iris.slack_watch")

CHANNEL = "slack"
#: Where Socket Mode hands out a connection, the one endpoint the app token is released for.
CONNECT_URL = "https://slack.com/api/apps.connections.open"
#: The Slack MCP server's tool that posts a message, and its arguments.
SEND_TOOL = "slack_send_message"
#: Message subtypes that are no message from a person: the app's own, a deletion, a join or leave.
PASSED = frozenset({"bot_message", "message_deleted", "channel_join", "channel_leave", "message_replied"})


class Slack(Channel):
    NAME, SECRET = CHANNEL, "SLACK_APP_TOKEN_ID"
    LINK_TEXT = ("To link your Slack account to Agience, create a Key in my.agience.ai for this assistant, "
                 "sealed to iris, and enter this code when it asks, within ten minutes: %s")

    async def opened(self, client: httpx.AsyncClient):
        from agience_chorus.iris import server as iris

        async def send(tool: str, arguments: dict) -> dict:
            got = json.loads(await iris.call_server(self.headers, self.server, "tools/call",
                                                    {"name": tool, "arguments": arguments}))
            if "error" in got:
                raise ValueError(got["error"])
            return got.get("result") or {}
        return send

    async def listen(self, client, directory, own, member_store, send) -> None:
        import websockets

        from agience_chorus.iris import server as iris
        token = await iris._fetch_secret_material(client, self.secret, self.server, self.headers,
                                                  endpoint=CONNECT_URL)
        r = await client.post(CONNECT_URL, headers={"Authorization": "Bearer %s" % token})
        r.raise_for_status()
        url = (r.json() or {}).get("url")
        if not url:
            raise ValueError("Slack gave no Socket Mode url: %s" % (r.json() or {}).get("error"))
        async with websockets.connect(url) as ws:
            await serve_slack(ws, directory, own, member_store, send=send)

    async def post(self, send, conversation: str, root: Optional[str], text: str) -> Optional[str]:
        return _posted_ts(await send(SEND_TOOL, {"channel_id": conversation, "message": text,
                                                 **({"thread_ts": root} if root else {})}))


Config = Slack


def heard(event: dict) -> Optional[dict]:
    """A person's message in a Socket Mode event, a direct message or one in a channel, as {channel,
    thread, ts, text, user, direct}, else None. Whether it is taken is the registry's (`Directory`).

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
    return {"channel": channel, "thread": thread_of(CHANNEL, channel, root), "ts": ts, "text": text, "user": user,
            "direct": event.get("channel_type") == "im"}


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
    """Each Socket Mode envelope acknowledged, and each person's message heard (`hear`), until Slack
    asks for a fresh connection or closes this one."""
    async for raw in ws:
        try:
            env = json.loads(raw)
        except (TypeError, ValueError):
            continue
        if env.get("envelope_id"):
            await ws.send(json.dumps({"envelope_id": env["envelope_id"]}))
        if env.get("type") == "disconnect":
            return
        said = heard((env.get("payload") or {}).get("event") or {}) if env.get("type") == "events_api" else None
        if said is not None:
            await hear(said, directory, store, member_store, emit, now, send)


def start(env: Callable[[str], str] = _env) -> Optional[Any]:
    """Start the adapter when it is turned on and configured: the task, else None."""
    return channel_watch.start(Slack, env)
