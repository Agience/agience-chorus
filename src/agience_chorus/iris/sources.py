"""Iris's sources: the channels a person already gets reach their feed as artifacts.

A source is an artifact (`application/vnd.agience.source+json`), its content `{"kind", "into",
...}`: what it reads (`kind`, an adapter below), the collection its items go into (`into`), and what
the adapter needs, such as the authorizer that holds its credential. Its type's `read` operation runs
`read_source` here: each item newer than the source's `cursor` is written into `into` as a message
artifact (`application/vnd.agience.message+json`) whose context names its channel, its sender, its
time, its id at the source and a link back to it, and the newest item's time is kept on the source
as its `cursor`, so an item is written once. The person's feed ranks those items with everything
else. A timer on the source fires `read` on a schedule, on the job grant its owner approved at Origin.

One shape for every channel: a source is configuration, and an adapter is one function that answers
the items newer than a cursor. Everything runs on the caller's delegation, so it reads and writes
only where the person may, and a credential is opened through the authorizer the source names,
released to iris for its endpoint only (`_fetch_secret_material`); none is written into an item, a
source or a log.
"""
from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, List

import httpx

SOURCE_TYPE = "application/vnd.agience.source+json"
MESSAGE_TYPE = "application/vnd.agience.message+json"
#: The most items one read of a source writes; the rest come on its next read.
PAGE = 25

GMAIL_LIST_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages"
CALENDAR_EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events"
GITHUB_NOTIFICATIONS_URL = "https://api.github.com/notifications"
#: How far back a source's first read reaches, in seconds.
FIRST_READ_S = 86_400

#: An item an adapter answers: its id at the source (`key`), `title`, `text`, `sender`, `at` (epoch
#: seconds) and `url`, the link that opens it at the source.
Item = Dict[str, Any]
Adapter = Callable[[httpx.AsyncClient, dict, str, float, dict], Awaitable[List[Item]]]


def _json(value: Any) -> dict:
    if isinstance(value, dict):
        return value
    try:
        got = json.loads(value or "{}")
    except (TypeError, ValueError):
        return {}
    return got if isinstance(got, dict) else {}


class Store:
    """Sources and items in Mantle, read and written on the caller's delegation."""

    def __init__(self, mantle: str, headers: dict, client: httpx.AsyncClient):
        self.mantle, self.headers, self.client = mantle.rstrip("/"), headers, client

    async def source(self, artifact_id: str) -> dict:
        r = await self.client.get("%s/artifacts/%s" % (self.mantle, artifact_id), headers=self.headers)
        r.raise_for_status()
        return r.json()

    async def write(self, into: str, context: dict, text: str) -> None:
        r = await self.client.post("%s/artifacts" % self.mantle, headers=self.headers,
                                   json={"container_id": into, "content_type": MESSAGE_TYPE,
                                         "context": context, "content": text})
        r.raise_for_status()

    async def keep(self, source: dict, **context) -> None:
        r = await self.client.patch("%s/artifacts/%s" % (self.mantle, source["id"]),
                                    headers=self.headers,
                                    json={"context": dict(_json(source.get("context")), **context)})
        r.raise_for_status()


# -- adapters ------------------------------------------------------------------------------------

async def gmail(client: httpx.AsyncClient, conf: dict, source_id: str, cursor: float,
                headers: dict) -> List[Item]:
    """The messages in the mailbox the source's authorizer reaches, newer than `cursor`, oldest
    first: Gmail's API, read only, on an access token the authorizer's refresh token mints."""
    from agience_chorus.iris import server as iris

    authorizer, config = await _authorizer(client, conf, headers)
    token = await iris._gmail_access_token(client, config, authorizer, headers)
    list_url = await _api_url(client, config, "gmail", GMAIL_LIST_URL)
    auth = {"Authorization": "Bearer %s" % token}
    query = " ".join(q for q in (str(conf.get("query") or "in:inbox"),
                                 "after:%d" % int(cursor) if cursor else "newer_than:1d") if q)
    listed = await client.get(list_url, headers=auth, params={"q": query, "maxResults": PAGE})
    listed.raise_for_status()
    items = []
    for ref in (listed.json() or {}).get("messages") or []:
        got = await client.get("%s/%s" % (list_url, ref["id"]), headers=auth,
                               params={"format": "metadata", "metadataHeaders": ["Subject", "From"]})
        got.raise_for_status()
        m = got.json() or {}
        head = {h.get("name"): h.get("value") for h in (m.get("payload") or {}).get("headers") or []}
        at = int(m.get("internalDate") or 0) / 1000.0
        if at <= cursor:
            continue
        items.append({"key": m.get("id") or ref["id"], "title": head.get("Subject") or "(no subject)",
                      "text": m.get("snippet") or "", "sender": head.get("From") or "", "at": at,
                      "url": "https://mail.google.com/mail/u/0/#all/%s" % (m.get("threadId") or ref["id"])})
    return sorted(items, key=lambda i: i["at"])


async def _api_url(client: httpx.AsyncClient, config: dict, kind: str, default: str) -> str:
    """The API URL a `kind` source reads: the one its platform client names under `endpoints`, else
    the provider's own (`default`)."""
    from agience_chorus.iris import server as iris

    if not config.get("client"):
        return default
    platform = await iris._platform_client(client, str(config["client"]), secret=False)
    return str((platform.get("endpoints") or {}).get(kind) or default)


async def _authorizer(client: httpx.AsyncClient, conf: dict, headers: dict) -> tuple:
    """The authorizer the source names, and its content, read on the caller's delegation."""
    from agience_chorus.iris import server as iris

    authorizer = str(conf.get("authorizer") or "")
    if not authorizer:
        raise ValueError("a %s source names its authorizer" % conf.get("kind"))
    r = await client.get("%s/artifacts/%s" % (iris.MANTLE_URI, authorizer), headers=headers)
    r.raise_for_status()
    return authorizer, _json(r.json().get("content"))


def _epoch(stamp: str) -> float:
    return datetime.fromisoformat(str(stamp).replace("Z", "+00:00")).timestamp()


def _stamp(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


async def google_calendar(client: httpx.AsyncClient, conf: dict, source_id: str, cursor: float,
                          headers: dict) -> List[Item]:
    """The events on the primary calendar the authorizer reaches that were made or changed after
    `cursor` (an invite is one), oldest change first, read only."""
    from agience_chorus.iris import server as iris

    authorizer, config = await _authorizer(client, conf, headers)
    token = await iris._gmail_access_token(client, config, authorizer, headers)
    since = cursor or time.time() - FIRST_READ_S
    events_url = await _api_url(client, config, "google_calendar", CALENDAR_EVENTS_URL)
    r = await client.get(events_url, headers={"Authorization": "Bearer %s" % token},
                         params={"updatedMin": _stamp(since), "singleEvents": "true",
                                 "orderBy": "updated", "maxResults": PAGE})
    r.raise_for_status()
    items = []
    for e in (r.json() or {}).get("items") or []:
        at = _epoch(e.get("updated") or "1970-01-01T00:00:00Z")
        if at <= cursor or e.get("status") == "cancelled":
            continue
        start = (e.get("start") or {}).get("dateTime") or (e.get("start") or {}).get("date") or ""
        who = e.get("organizer") or {}
        items.append({"key": e.get("id"), "title": e.get("summary") or "(no title)",
                      "text": "Starts %s" % start if start else "", "at": at,
                      "sender": who.get("displayName") or who.get("email") or "",
                      "url": e.get("htmlLink") or ""})
    return sorted(items, key=lambda i: i["at"])


def _github_page(api_url: str) -> str:
    """The github.com page an API url of an issue or a pull request is shown at."""
    path = str(api_url or "").replace("https://api.github.com/repos/", "", 1)
    return "https://github.com/" + path.replace("/pulls/", "/pull/", 1) if path else ""


async def github(client: httpx.AsyncClient, conf: dict, source_id: str, cursor: float,
                 headers: dict) -> List[Item]:
    """The person's GitHub notifications (review requests, mentions, assignments) changed after
    `cursor`, oldest first, on the token the authorizer holds, released for GitHub's API only."""
    from agience_chorus.iris import server as iris

    authorizer, config = await _authorizer(client, conf, headers)
    secret = str(config.get("token_artifact_id") or "")
    if not secret:
        raise ValueError("a github source's authorizer names its token_artifact_id")
    token = await iris._fetch_secret_material(client, secret, authorizer, headers,
                                              endpoint=GITHUB_NOTIFICATIONS_URL)
    since = cursor or time.time() - FIRST_READ_S
    r = await client.get(GITHUB_NOTIFICATIONS_URL,
                         headers={"Authorization": "Bearer %s" % token, "Accept": "application/vnd.github+json"},
                         params={"since": _stamp(since), "participating": "true", "per_page": PAGE})
    r.raise_for_status()
    items = []
    for n in r.json() or []:
        at = _epoch(n.get("updated_at") or "1970-01-01T00:00:00Z")
        if at <= cursor:
            continue
        subject, repo = n.get("subject") or {}, (n.get("repository") or {}).get("full_name") or ""
        items.append({"key": n.get("id"), "title": subject.get("title") or "(no title)",
                      "text": "%s: %s in %s" % (str(n.get("reason") or "").replace("_", " "),
                                                subject.get("type") or "", repo),
                      "sender": repo, "at": at, "url": _github_page(subject.get("url") or "")})
    return sorted(items, key=lambda i: i["at"])


ADAPTERS: Dict[str, Adapter] = {"gmail": gmail, "google_calendar": google_calendar, "github": github}

#: The API URLs each kind reads, where a token that does not expire may be sent (`connect`).
READS: Dict[str, tuple] = {"gmail": (GMAIL_LIST_URL,), "google_calendar": (CALENDAR_EVENTS_URL,),
                           "github": (GITHUB_NOTIFICATIONS_URL,)}


# -- the watcher ---------------------------------------------------------------------------------

async def read_source(store: Store, client: httpx.AsyncClient, source: dict,
                      adapters: Dict[str, Adapter] = ADAPTERS) -> int:
    """Write the source's new items into its collection, oldest first, and keep the newest one's
    time as its cursor after each, so a failure part way writes none twice. The count written."""
    conf = _json(source.get("content"))
    kind, into = str(conf.get("kind") or ""), str(conf.get("into") or "")
    adapter = adapters.get(kind)
    if adapter is None or not into:
        raise ValueError("source %s: no adapter for kind %r, or no collection to write into"
                         % (source.get("id"), kind))
    cursor = float(_json(source.get("context")).get("cursor") or 0)
    written = 0
    for item in (await adapter(client, conf, source["id"], cursor, store.headers))[:PAGE]:
        await store.write(into, {"title": item["title"], "channel": kind, "source": source["id"],
                                 "inbound": {"channel": kind, "via": "source"}, "origin": item["key"], "sender": item.get("sender") or "",
                                 "at": item["at"], "url": item.get("url") or ""}, item.get("text") or "")
        source = dict(source, context=dict(_json(source.get("context")), cursor=item["at"]))
        await store.keep(source, cursor=item["at"])
        written += 1
    return written
