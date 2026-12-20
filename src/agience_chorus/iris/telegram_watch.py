"""Iris's Telegram channel adapter: what people say in bound Telegram chats is held in Agience.

The registry, links, threads and replies are the channel core's (`channel_watch`); this is the Bot
API's long poll in (`getUpdates`) and `sendMessage` out. A binding's conversation is a chat id, a
thread's root is the message a message answers, or its own, and a member is a Telegram user id, the
one identity a display name or username cannot spoof. A public group's binding is `open`.

Settings are `TELEGRAM_REGISTRY_ID`, `TELEGRAM_GRANT_KEY`, `TELEGRAM_SERVER_ID` (the card that names
the bot token) and `TELEGRAM_TOKEN_ID`, on when `TELEGRAM_WATCH_ENABLED`. The bot token is that
sealed secret, released for the Bot API's host only. The Bot API takes it in each request's path, so
it is kept out of the HTTP client's request log, and a refusal is reported by method, never by URL.
"""
from __future__ import annotations

import logging
import time
from typing import Any, Callable, Optional

import httpx

from agience_chorus.iris import channel_watch
from agience_chorus.iris.channel_watch import Channel, Directory, Store, _env, hear, thread_of

log = logging.getLogger("agience-server-iris.telegram_watch")

CHANNEL = "telegram"
#: The Bot API's host, the one place the bot token is released for.
API = "https://api.telegram.org"
#: How long one getUpdates waits for a message before it answers empty.
POLL_S = 50


class _Hidden(logging.Filter):
    """The HTTP client's log lines with each bot token in use replaced."""

    tokens: set = set()

    def filter(self, record: logging.LogRecord) -> bool:
        line = record.getMessage()
        if any(t in line for t in self.tokens):
            for t in self.tokens:
                line = line.replace(t, "<token>")
            record.msg, record.args = line, None
        return True


_HIDDEN = _Hidden()
logging.getLogger("httpx").addFilter(_HIDDEN)


def bot(client: httpx.AsyncClient, token: str):
    """`send(method, arguments)` on the Bot API with `token`: the call's result, or ValueError."""
    _HIDDEN.tokens.add(token)

    async def send(method: str, arguments: dict):
        r = await client.post("%s/bot%s/%s" % (API, token, method), json=arguments, timeout=POLL_S + 10)
        body = r.json() if r.content else {}
        if not isinstance(body, dict) or not body.get("ok"):
            raise ValueError("the Bot API refused %s (%s)" % (method, r.status_code))
        return body.get("result")
    return send


class Telegram(Channel):
    NAME, SECRET = CHANNEL, "TELEGRAM_TOKEN_ID"
    LINK_TEXT = ("To link your Telegram account to Agience, create a Key in my.agience.ai for this assistant, "
                 "sealed to iris, and enter this code when it asks, within ten minutes: %s")

    async def opened(self, client: httpx.AsyncClient):
        from agience_chorus.iris import server as iris
        return bot(client, await iris._fetch_secret_material(client, self.secret, self.server, self.headers,
                                                             endpoint=API + "/"))

    async def listen(self, client, directory, own, member_store, send) -> None:
        offset = None
        while True:
            offset = await poll(send, directory, own, member_store, offset)

    async def post(self, send, conversation: str, root: Optional[str], text: str) -> Optional[str]:
        got = await send("sendMessage", {"chat_id": conversation, "text": text,
                                         **({"reply_to_message_id": int(root)} if root else {})})
        return str(got["message_id"]) if isinstance(got, dict) and got.get("message_id") else None


def heard(update: dict) -> Optional[dict]:
    """A person's text message in an update, as {channel, thread, ts, text, user, direct}, else None.
    A bot's message, an edit and anything not text are passed over."""
    msg = update.get("message")
    if not isinstance(msg, dict):
        return None
    sender, chat, text = msg.get("from") or {}, msg.get("chat") or {}, (msg.get("text") or "").strip()
    if sender.get("is_bot") or not (sender.get("id") and chat.get("id") and msg.get("message_id") and text):
        return None
    channel = str(chat["id"])
    root = (msg.get("reply_to_message") or {}).get("message_id") or msg["message_id"]
    return {"channel": channel, "thread": thread_of(CHANNEL, channel, str(root)), "ts": str(msg["message_id"]),
            "text": text, "user": str(sender["id"]), "direct": chat.get("type") == "private"}


async def poll(send, directory: Directory, store: Store, member_store, offset: Optional[int] = None,
               emit=log.info, now: Callable[[], float] = time.monotonic) -> Optional[int]:
    """One long poll: each update after `offset` heard once, and the next offset, which tells the Bot
    API the ones before it are done."""
    asked = {"timeout": POLL_S, "allowed_updates": ["message"], **({"offset": offset} if offset else {})}
    for update in await send("getUpdates", asked) or []:
        offset = max(offset or 0, int(update["update_id"]) + 1)
        said = heard(update)
        if said is not None:
            await hear(said, directory, store, member_store, emit, now, send)
    return offset


def start(env: Callable[[str], str] = _env) -> Optional[Any]:
    """Start the adapter when it is turned on and configured: the task, else None."""
    return channel_watch.start(Telegram, env)
