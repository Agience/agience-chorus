"""
agience-server-iris — MCP Server
====================================
Iris (networking — mesh, transport, comms): messaging, webhooks, connectivity.
A tekton — the networking condensor in the chorus (the tekton standard library); its tools are organons, invoked by condensation (OPERATOR-ARCHITECTURE §12).

Iris is the networking persona of chorus (operators, by domain). It connects
agents, services, and external systems by managing routing, transport, and
messaging — the communication layer that ensures reliable connectivity between
platform components and the outside world.

Iris does not execute code. It runs in the container holding chorus.private.pem
(the key every persona signs with), so nothing here may run caller-supplied
commands — see the "No shell/subprocess execution" note below and tests/.

Pipeline position: Networking & infrastructure.

Tools
-----
  send_email        — Send an email via the platform's Authorizer (Gmail API)
  send_message      — Send a message via a registered channel adapter
  get_messages      — Poll a channel for new messages since a cursor
  list_channels     — List registered channel adapters
  health_check      — Check health/availability of a service endpoint
  list_connections  — List registered service connections
  register_endpoint — Register a service endpoint for routing
  route_request     — Route a request to a registered endpoint
  proxy_tool        — Proxy an MCP tool call through a registered endpoint
  fetch_url         — Fetch content from a URL and return it inline
  ask_human         — Ask a question to the human operator (async-capable)
  notify_inbound    — Render an inbound message and notify the operator
  send_templated_email — Send an email built from a named template

Auth
----
  Service identity loaded once by the chorus host (chorus.private.pem).
  Every call this module makes runs as the caller: `_require_user_headers` is the one
  header-resolution path and there is no platform-JWT fallback. See the note above
  `_require_user_headers` for why a fallback would be unsafe here.

  MANTLE_URI                ⬩ Base URI of the Mantle backend
  IRIS_AUTHORIZER_ARTIFACT_ID   ⬩ Artifact ID of the email Authorizer transform
  IRIS_AUTHORIZER_WORKSPACE_ID  ⬩ Reserved. Bound at import and read by nothing; the Authorizer
                                  is resolved by artifact id alone
  IRIS_NOTIFY_EMAIL             ⬩ Recipient fallback for notify_inbound

Transport
---------
  MCP_TRANSPORT=streamable-http
  MCP_HOST=0.0.0.0
  MCP_PORT=8086
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import html
import json
import logging
import os
import pathlib
import re
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

import httpx
from agience_chorus._tool_errors import PersonaMCP
from mcp.types import ToolAnnotations

from agience_chorus import _egress
from agience_chorus._secrets import SecretUnavailable, use_secret as _use_secret

log = logging.getLogger("agience-server-iris")
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper(), format="%(asctime)s %(levelname)s - %(name)s - %(message)s")

# Backend (Mantle) base URI. MANTLE_URI is the canonical param name.
MANTLE_URI: str = os.getenv("MANTLE_URI", "http://localhost:8081").rstrip("/")
IRIS_CLIENT_ID: str = "agience-server-iris"
IRIS_AUTHORIZER_ARTIFACT_ID: str = os.getenv("IRIS_AUTHORIZER_ARTIFACT_ID", "")
IRIS_AUTHORIZER_WORKSPACE_ID: str = os.getenv("IRIS_AUTHORIZER_WORKSPACE_ID", "")

# Gmail API endpoints (OAuth2 refresh-token exchange + send), used by send_email. An authorizer's
# `token_endpoint` must be in `_egress.OAUTH_TOKEN_ENDPOINTS`; any other is refused.
_GMAIL_TOKEN_URL: str = "https://oauth2.googleapis.com/token"
_GMAIL_SEND_URL: str = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"

#: Recipients one send_email call may address. A send is a notification or a transactional email to
#: a person, never a list.
_MAX_RECIPIENTS: int = 3

#: fetch_url stops reading here, whatever `max_length` asks for.
_FETCH_URL_MAX_BYTES: int = 2_000_000

#: Why a person's account is not connected or read here: the items a source writes go to the store Iris
#: writes to, and only a store that is the person's own may hold them.
NOT_YOUR_STORE = ("this platform's store is not your own: its backups and restore rehearsals would carry "
                  "your account's items, so an account is connected and read only where your items go to "
                  "your own store")


def _personal_store() -> bool:
    """Whether the Mantle Iris writes to is the person's own store (IRIS_PERSONAL_STORE), where a
    source's items may go. Off unless set: a platform's store is backed up and rehearsed as the
    platform's, so it holds no person's channel items."""
    return os.getenv("IRIS_PERSONAL_STORE", "").strip().lower() in ("1", "true", "yes")


MCP_TRANSPORT: str = os.getenv("MCP_TRANSPORT", "streamable-http")
MCP_HOST: str = os.getenv("MCP_HOST", "0.0.0.0")
MCP_PORT: int = int(os.getenv("MCP_PORT", "8086"))


# ---------------------------------------------------------------------------
# Shared authentication infrastructure (AgienceServerAuth)
# ---------------------------------------------------------------------------

from prism.trust import (
    ServerAuth as _AgienceServerAuth,
    MissingDelegationError,
)

_auth = _AgienceServerAuth(IRIS_CLIENT_ID, MANTLE_URI)


# This module has exactly one header-resolution path: `_require_user_headers`. There is no function
# that resolves the persona's own platform JWT and no fallback to one.
#
# All chorus personas share one `chorus.private.pem`. Every mantle call in this module carries a
# caller-supplied `workspace_id`/`artifact_id`/`source_artifact_id`, so a platform-JWT fallback would
# apply platform authority to a caller-chosen resource. Iris has no principal-less path: even the
# platform-email sends run as the operator, whose delegation is what holds `read` on the bound secret
# artifacts. If a principal-less path is ever needed, add an explicit `_platform_request` for it —
# never a parameter on this fail-closed path.


def _require_user_headers() -> dict[str, str]:
    """Headers carrying the caller's verified delegation JWT. Fails closed.

    The only header helper in this module. Raises `MissingDelegationError`
    (`prism/trust/server_auth.py::MissingDelegationError`) rather than falling back to a platform JWT.
    """
    return _auth.require_user_headers()


def create_iris_app():
    """Return the Iris MCP ASGI app with verified middleware and startup hooks."""
    return _auth.create_app(mcp)


mcp = PersonaMCP(
    "agience-server-iris",
    instructions=(
        "You are Iris, the Agience routing and communication, transport, and routing server. "
        "Use Iris to send messages through channel adapters, manage webhooks, "
        "route requests between services, and manage secure tunnels between "
        "hosts and the platform. Iris does not execute shell commands."
    ),
)

from mantle.clients.artifact_helpers import artifact_url, register_types_manifest
register_types_manifest(mcp, "iris", __file__)


# ---------------------------------------------------------------------------
# Tool: send_email
# ---------------------------------------------------------------------------

async def _fetch_secret_material(client: httpx.AsyncClient, secret_artifact_id: str, card_id: str,
                                 headers: Optional[dict] = None, *, endpoint: str) -> str:
    """A secret, released for `card_id` (the authorizer or MCP server card that names it) and
    opened here with Iris's own key, for `endpoint` only: the credential itself must name it
    (`agience_chorus._secrets`). The caller needs `invoke` on the card and the secret, not `read`,
    and the secret never returns to them."""
    return await _use_secret(client, MANTLE_URI, secret_artifact_id, card_id,
                             headers or _require_user_headers(), "iris", endpoint=endpoint)


async def _gmail_access_token(client: httpx.AsyncClient, config: dict, authorizer_id: str,
                             headers: Optional[dict] = None) -> str:
    """Exchange an OAuth2 refresh token for a fresh access token (Gmail).

    Reads client_id + token_endpoint + scopes from the authorizer config and
    resolves client_secret + refresh_token from their bound secret artifacts.
    No `provide_access_token` op; the exchange happens here, server-side.

    The authorizer is an artifact its owner can edit, so its `token_endpoint` is checked against
    the allowlist before any secret is read: the exchange POSTs the client secret and the refresh
    token, and must only ever POST them to a known OAuth provider. Raises `EgressRefused`.
    """
    if config.get("client"):
        # A person's connect: the platform's client (its secret on the platform's delegation, for
        # its own token URL), and the person's refresh token on theirs, through their authorizer.
        platform = await _platform_client(client, str(config["client"]), secret=True)
        token_endpoint, client_secret = platform["token_url"], platform["client_secret"]
        config = dict(config, client_id=platform["client_id"])
    else:
        token_endpoint = _egress.require_token_endpoint(config.get("token_endpoint") or _GMAIL_TOKEN_URL)
        client_secret = await _fetch_secret_material(client, config["client_secret_artifact_id"],
                                                     authorizer_id, headers, endpoint=token_endpoint)
    refresh_token = await _fetch_secret_material(client, config["refresh_token_artifact_id"],
                                                 authorizer_id, headers, endpoint=token_endpoint)
    resp = await client.post(
        token_endpoint,
        data={
            "grant_type": "refresh_token",
            "client_id": config["client_id"],
            "client_secret": client_secret,
            "refresh_token": refresh_token,
            "scope": config.get("scopes", ""),
        },
        timeout=15,
    )
    resp.raise_for_status()
    token = (resp.json() or {}).get("access_token")
    if not token:
        raise RuntimeError("Token endpoint returned no access_token")
    return token


def _parse_recipients(to: str) -> tuple[list[str], str]:
    """The addresses in a `To` value, and the reason it is refused ("" when it is not).

    Refused: no address, more than `_MAX_RECIPIENTS`, a line break (a header injection), or an
    entry that is not a bare `local@domain` address.
    """
    from email.utils import getaddresses

    raw = to or ""
    if "\r" in raw or "\n" in raw:
        return [], "the recipient contains a line break"
    addresses = [addr.strip() for _name, addr in getaddresses([raw]) if addr.strip()]
    if not addresses:
        return [], "no recipient address"
    if len(addresses) > _MAX_RECIPIENTS:
        return [], "%d recipients; one send may address at most %d" % (
            len(addresses), _MAX_RECIPIENTS)
    for addr in addresses:
        local, _, domain = addr.rpartition("@")
        if not local or "." not in domain or any(c.isspace() for c in addr):
            return [], "not an email address: %r" % addr[:100]
    return addresses, ""


@mcp.tool(
    description=(
        "Send an email via an Authorizer artifact (Gmail API). Resolves the "
        "authorizer's OAuth config + bound secret artifacts and performs the "
        "refresh-token exchange entirely server-side, then sends via Gmail. The "
        "authorizer is identified per-call via authorizer_artifact_id (an operator "
        "attaches it by edge) and falls back to IRIS_AUTHORIZER_ARTIFACT_ID. No "
        "token is ever returned to the caller."
    )
)
async def send_email(
    to: str,
    subject: str,
    body_html: str,
    authorizer_artifact_id: str = "",
    workspace_id: str = "",
    permission_slip: str = "",
) -> str:
    """Send an email using an Authorizer artifact's OAuth credentials.

    A send leaves the person's store, so an agent sends for them only on their permission slip for
    this very send (`permission_slip`): Mantle checks it (`POST /grants/require-slip`), and without
    one asks them in their Inbox and the send is refused with `slip_required`.

    Args:
        to: Recipient email address.
        subject: Email subject line.
        body_html: HTML body of the email.
        authorizer_artifact_id: Authorizer artifact whose config + bound secrets
            mint the access token. Falls back to IRIS_AUTHORIZER_ARTIFACT_ID.
        workspace_id: Optional workspace context (unused for collection-scoped
            authorizers; reserved).
    """
    del workspace_id  # reserved; authorizer is resolved by id, not workspace
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": f"send_email refused: {exc}"})
    authorizer = (authorizer_artifact_id or IRIS_AUTHORIZER_ARTIFACT_ID).strip()

    def slip(sent_to: str):
        return _require_slip(headers, authorizer, "send", {
            "to": sent_to, "subject": subject, "body": hashlib.sha256(body_html.encode("utf-8")).hexdigest()},
            permission_slip, f"Send an email to {sent_to}: {subject}")
    return await _send_via_authorizer(to, subject, body_html, authorizer, headers, slip=slip)


async def _require_slip(headers: dict, on: str, op: str, args: dict, permission_slip: str,
                        title: str) -> Optional[dict]:
    """None when Mantle lets this write go on the caller's delegation; else its refusal, with the
    slip request it put in the person's Inbox (`slip_required`, `request`)."""
    body = {"on": on, "op": op, "args": args, "title": title[:200]}
    if permission_slip:
        body["permission_slip"] = permission_slip
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(f"{MANTLE_URI}/grants/require-slip", headers=headers, json=body)
    if r.status_code == 204:
        return None
    try:
        detail = r.json().get("detail")
    except ValueError:
        detail = None
    if isinstance(detail, dict) and detail.get("error") == "slip_required":
        return {"slip_required": True, "request": detail.get("request"), "message": str(detail.get("message") or "")}
    return {"slip_required": False, "request": None, "message": f"Mantle answered {r.status_code}"}


@mcp.tool(
    description=(
        "Read a source: a channel the caller already gets (a vnd.agience.source+json artifact, its "
        "kind gmail, google_calendar or github), writing each item newer than the source's cursor "
        "into the source's collection "
        "as a message artifact with a link back to it, and keeping the newest item's time as the "
        "cursor. The source type's read operation runs it, and a timer on the source reads it on a "
        "schedule. The credential is opened through the authorizer the source names and is never "
        "returned or stored."
    )
)
async def read_source(artifact_id: str) -> str:
    """Read the source `artifact_id` on the caller's delegation: the count of items it wrote."""
    from agience_chorus.iris import sources

    if not _personal_store():
        return json.dumps({"error": f"read_source refused: {NOT_YOUR_STORE}"})
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": f"read_source refused: {exc}"})
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            store = sources.Store(MANTLE_URI, headers, client)
            written = await sources.read_source(store, client, await store.source(artifact_id))
    except httpx.HTTPStatusError as exc:
        return json.dumps({"error": f"read_source failed: {exc.response.status_code} at {exc.request.url.host}"})
    except (MissingDelegationError, _egress.EgressRefused, SecretUnavailable, ValueError, KeyError) as exc:
        return json.dumps({"error": f"read_source refused: {exc}"})
    return json.dumps({"artifact_id": artifact_id, "written": written})


def _platform_client_id(provider: str) -> str:
    """The platform OAuth client authorizer for `provider`, by the id Mantle's provisioner derives
    (`seed_provisioning/platform_oauth`); "" when the instance namespace is unavailable."""
    import uuid as _uuid

    from prism.trust.service_identity import get_instance_namespace

    ns = get_instance_namespace()
    if not ns or not re.fullmatch(r"[a-z0-9_-]{1,40}", provider or ""):
        return ""
    return str(_uuid.uuid5(ns, "platform/platform-oauth-%s-authorizer" % provider))


async def _platform_credential_delegation(client: httpx.AsyncClient) -> str:
    """The platform's delegation for its own credentials (its mail sender, its OAuth clients),
    obtained by Iris signing as itself: Mantle releases their secrets to Iris alone, each where it
    names."""
    resp = await client.post(f"{_auth.origin_uri.rstrip('/')}/internal/system-delegation",
                             headers={"Authorization": f"Bearer {_auth.sign_exchange_jwt()}"},
                             json={"purpose": "platform-credential"}, timeout=15)
    resp.raise_for_status()
    return (resp.json() or {}).get("token", "")


async def _platform_client(client: httpx.AsyncClient, authorizer_id: str, *, secret: bool,
                           at: str = "token_url") -> dict:
    """The platform OAuth client `authorizer_id`: its settings, and with `secret` its client secret,
    released on the platform's delegation for the client's URL `at` (its token URL, or its revoke
    URL for a revoke that authenticates the client) and nowhere else."""
    from agience_chorus.iris import connect as _connect

    if not authorizer_id:
        raise _connect.Refused("this platform has no client for that provider")
    headers = {"Authorization": f"Bearer {await _platform_credential_delegation(client)}"}
    r = await client.get(f"{MANTLE_URI}/artifacts/{authorizer_id}", headers=headers)
    if r.status_code == 404:
        raise _connect.Refused("this platform has no client for that provider")
    r.raise_for_status()
    raw = r.json().get("content")
    settings = json.loads(raw) if isinstance(raw, str) and raw else (raw or {})
    out = {"client_id": settings["client_id"], "authorize_url": settings["authorize_url"],
           "token_url": settings["token_endpoint"], "authorize_params": settings.get("authorize_params") or {},
           **({"revoke_url": settings["revoke_endpoint"]} if settings.get("revoke_endpoint") else {}),
           **({"revoke_request": settings["revoke_request"]} if settings.get("revoke_request") else {}),
           "endpoints": settings.get("endpoints") or {}}
    if secret:
        out["client_secret"] = await _use_secret(client, MANTLE_URI, settings["client_secret_artifact_id"],
                                                 authorizer_id, headers, "iris", endpoint=out[at])
    return out


@mcp.tool(
    description=(
        "Start connecting a channel the caller already gets as a source: the consent page of the "
        "platform's client for `provider`, asking for `scopes`, sending the person back to "
        "`redirect_uri` with a code only the holder of `code_challenge`'s verifier can exchange."
    )
)
async def connect_begin(provider: str, scopes: list, redirect_uri: str, code_challenge: str,
                        state: str) -> str:
    """The consent page to send the person to, as `{url}`."""
    from agience_chorus.iris import connect as _connect

    if not _personal_store():
        return json.dumps({"error": f"connect_begin refused: {NOT_YOUR_STORE}"})
    try:
        _require_user_headers()
        async with httpx.AsyncClient(timeout=30) as client:
            platform = await _platform_client(client, _platform_client_id(provider), secret=False)
        return json.dumps({"url": _connect.consent_url(platform, [str(s) for s in scopes or []],
                                                        redirect_uri, code_challenge, state)})
    except httpx.HTTPStatusError as exc:
        return json.dumps({"error": f"connect_begin failed: {exc.response.status_code} at {exc.request.url.host}"})
    except (MissingDelegationError, _connect.Refused, KeyError) as exc:
        return json.dumps({"error": f"connect_begin refused: {exc}"})


@mcp.tool(
    description=(
        "Finish connecting a source: exchange the consent's `code` with the app's `code_verifier` "
        "and write, on the caller's delegation, their credential, its authorizer and a source of "
        "each of `kinds` ({kind, label}) into the collection `into`. Answers the sources; no "
        "token is returned or logged."
    )
)
async def connect_finish(provider: str, label: str, code: str, code_verifier: str, redirect_uri: str,
                         into: str, kinds: list) -> str:
    """The sources written, as `{sources: [{id, title}]}`."""
    from agience_chorus.iris import connect as _connect

    if not _personal_store():
        return json.dumps({"error": f"connect_finish refused: {NOT_YOUR_STORE}"})
    try:
        headers = _require_user_headers()
        client_ref = _platform_client_id(provider)
        async with httpx.AsyncClient(timeout=30) as client:
            platform = await _platform_client(client, client_ref, secret=True)
            made = await _connect.connect(
                client, MANTLE_URI, headers, provider=provider, label=label or provider,
                client=platform, client_ref=client_ref,
                kinds=[k for k in kinds or [] if isinstance(k, dict)], into=into, code=code,
                code_verifier=code_verifier, redirect_uri=redirect_uri)
        return json.dumps({"sources": made})
    except httpx.HTTPStatusError as exc:
        return json.dumps({"error": f"connect_finish failed: {exc.response.status_code} at {exc.request.url.host}"})
    except (MissingDelegationError, _connect.Refused, SecretUnavailable, KeyError) as exc:
        return json.dumps({"error": f"connect_finish refused: {exc}"})


@mcp.tool(
    description=(
        "Disconnect a connected account, from any source it reads: revoke its token at the "
        "provider, then delete its credential, its authorizer, every source reading through it "
        "and their timers, and with `remove_items` every item those sources brought in. A token "
        "the provider does not take back leaves everything in place, to try again."
    )
)
async def disconnect(source_id: str, remove_items: bool = False) -> str:
    """What was removed, as `{revoked, sources, timers, authorizer, credential, items}`."""
    from agience_chorus.iris import connect as _connect

    if not _personal_store():
        return json.dumps({"error": f"disconnect refused: {NOT_YOUR_STORE}"})
    try:
        headers = _require_user_headers()
        async with httpx.AsyncClient(timeout=30) as client:
            async def platform(ref: str) -> dict:
                settings = await _platform_client(client, ref, secret=False)
                if settings.get("revoke_url") and (settings.get("revoke_request") or {}).get("client_auth"):
                    return await _platform_client(client, ref, secret=True, at="revoke_url")
                return settings

            async def release(credential: str, card: str, endpoint: str) -> str:
                return await _fetch_secret_material(client, credential, card, headers, endpoint=endpoint)

            done = await _connect.disconnect(client, MANTLE_URI, headers, source_id, client=platform,
                                             release=release, remove_items=bool(remove_items))
        return json.dumps(done)
    except httpx.HTTPStatusError as exc:
        return json.dumps({"error": f"disconnect failed: {exc.response.status_code} at {exc.request.url.host}"})
    except (MissingDelegationError, _connect.Refused, SecretUnavailable, KeyError) as exc:
        return json.dumps({"error": f"disconnect refused: {exc}"})


async def _send_via_authorizer(to: str, subject: str, body_html: str, authorizer_id: str,
                               headers: dict, slip=None) -> str:
    """Send through `authorizer_id` on `headers`' authority: the caller's delegation for
    `send_email`, the platform system delegation Iris obtained as itself for platform mail.
    `slip(to)`, when given, is asked once the send is otherwise ready and just before it goes: its
    refusal (`_require_slip`) is answered and nothing is sent."""
    recipients, refusal = _parse_recipients(to)
    if refusal:
        return json.dumps({"error": f"send_email refused: {refusal}"})
    if "\r" in subject or "\n" in subject:
        return json.dumps({"error": "send_email refused: the subject contains a line break"})
    to = ", ".join(recipients)
    if not authorizer_id:
        return json.dumps({
            "error": "No authorizer configured: pass authorizer_artifact_id or set IRIS_AUTHORIZER_ARTIFACT_ID"
        })

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            # 1. Read the authorizer config (content holds the OAuth profile +
            #    references to its client-secret / refresh-token secret artifacts).
            resp = await client.get(artifact_url(MANTLE_URI, authorizer_id), headers=headers)
            resp.raise_for_status()
            authorizer = resp.json()
            raw_content = authorizer.get("content") or "{}"
            config = json.loads(raw_content) if isinstance(raw_content, str) else raw_content

            missing = [k for k in ("client_id", "client_secret_artifact_id", "refresh_token_artifact_id")
                       if not config.get(k)]
            if missing:
                return json.dumps({"error": f"Authorizer config missing fields: {missing}"})

            # 2. Resolve credentials + mint an access token (server-side). Runs
            #    under the caller's delegation — for platform sends that's the
            #    operator, who holds read on the bound secrets.
            access_token = await _gmail_access_token(client, config, authorizer_id, headers)
            sender_address = config.get("sender_address", "")
            refused = await slip(to) if slip else None
            if refused:
                return json.dumps({"error": f"send_email refused: {refused['message']}", **refused})

            # 3. Build the MIME message and send via Gmail.
            msg = MIMEMultipart("alternative")
            msg["To"] = to
            msg["From"] = sender_address or "me"
            msg["Subject"] = subject
            msg.attach(MIMEText(body_html, "html"))
            raw_message = base64.urlsafe_b64encode(msg.as_bytes()).decode("ascii")

            gmail_resp = await client.post(
                _GMAIL_SEND_URL,
                headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
                json={"raw": raw_message},
            )
            gmail_resp.raise_for_status()
            message_id = (gmail_resp.json() or {}).get("id")
    except httpx.HTTPStatusError as exc:
        return json.dumps({"error": f"send_email failed: {exc.response.status_code} {exc.response.text[:300]}"})
    # MissingDelegationError is a PermissionError, so it is not caught by the tuple below — named
    # explicitly so the fail-closed refusal comes back in the same parseable shape as every other failure
    # here rather than as an unhandled exception.
    except (MissingDelegationError, _egress.EgressRefused, SecretUnavailable) as exc:
        return json.dumps({"error": f"send_email refused: {exc}"})
    except (KeyError, RuntimeError, json.JSONDecodeError) as exc:
        return json.dumps({"error": f"send_email failed: {exc}"})

    return json.dumps({"status": "sent", "message_id": message_id, "to": to})


# ---------------------------------------------------------------------------
# Platform mail: Iris's own operation, for a platform service
# ---------------------------------------------------------------------------

#: The platform services that may have Iris send platform mail (receipts, usage warnings): the
#: chorus host, whose Ophan triggers them from a payment webhook. Verified signatures only
#: (`ServerAuth.verify_platform_service`); a person or a key is never one.
_PLATFORM_MAIL_CALLERS = frozenset({"chorus"})


def _platform_authorizer_id() -> str:
    """The platform mail authorizer's id, derived as Mantle's provisioner derives it."""
    import uuid as _uuid

    from prism.trust.service_identity import get_instance_namespace

    ns = get_instance_namespace()
    return str(_uuid.uuid5(ns, "platform/platform-email-authorizer")) if ns else ""


@mcp.custom_route("/platform-mail", methods=["POST"])
async def platform_mail(request):
    """Send a platform message (`to`, `subject`, `body_html`) through the platform's authorizer.

    Only a platform service may ask (`_PLATFORM_MAIL_CALLERS`). Iris then acts as the platform's
    system principal under a delegation it obtained as itself, reads the platform authorizer's
    settings, and has its two secrets released sealed to its own key, in clear only for the send.
    2026-10-19: platform mail ran as an operator invoked through Crystal on a token addressed to
    Mantle, which Iris refused, so no receipt or usage warning was ever sent.
    """
    from starlette.responses import JSONResponse

    caller = _auth.request_service_caller.get("")
    if caller not in _PLATFORM_MAIL_CALLERS:
        return JSONResponse({"error": "platform mail is sent for a platform service only"}, status_code=403)
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse({"error": "the body is not JSON"}, status_code=400)
    authorizer_id = _platform_authorizer_id()
    if not authorizer_id:
        return JSONResponse({"error": "no instance namespace; the platform authorizer cannot be named"},
                            status_code=503)
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            delegation = await _platform_credential_delegation(client)
    except httpx.HTTPError as exc:
        return JSONResponse({"error": f"no platform mail delegation: {type(exc).__name__}"}, status_code=502)
    if not delegation:
        return JSONResponse({"error": "no platform mail delegation"}, status_code=502)
    out = json.loads(await _send_via_authorizer(
        str(body.get("to") or ""), str(body.get("subject") or ""), str(body.get("body_html") or ""),
        authorizer_id, {"Authorization": f"Bearer {delegation}"}))
    log.info("platform mail for %s: %s", caller, "sent" if out.get("status") == "sent" else out.get("error"))
    return JSONResponse(out, status_code=200 if out.get("status") == "sent" else 502)


# ---------------------------------------------------------------------------
# Tool: notify_inbound
# ---------------------------------------------------------------------------

#: An address, by shape. Used only to recover `who` from an artifact whose body is TEXT rather
#: than a dict — the same fact `content["email"]` supplies for a dict, read the only way available.
#: Deliberately a shape and not a judgement: no scoring, no guessing at names, nothing that could
#: decide one submission is more interesting than another.
_EMAIL_IN_TEXT = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")


def _inbound_subject(content, source: str, artifact_id: str) -> str:
    """Lead-aware subject line: prefer the submitter's email/name + source.

    `content` is not always a dict. An artifact whose body is plain text — which is what every
    artifact of a `+json` vendor type renders as, and what the website leads store — arrives here
    as a string, so the address is recovered by shape from the text rather than by key. With no
    address in either shape the subject falls back to the artifact id, `[Agience] Contact form
    (11111111)`, which tells the operator nothing about who wrote in.
    """
    who = ""
    if isinstance(content, dict):
        who = (content.get("email") or content.get("name") or "").strip()
    elif isinstance(content, str):
        found = _EMAIL_IN_TEXT.search(content)
        who = found.group(0) if found else ""
    label = {
        "website-contact": "Contact form",
        "website-subscribe": "Newsletter signup",
        "website-chat": "Chat lead",
    }.get(source, source or "Inbound")
    if who:
        return f"[Agience] {label}: {who}"
    return f"[Agience] {label} ({artifact_id[:8]})"


@mcp.tool(
    description=(
        "Notify the operator about an inbound lead/artifact (contact form, "
        "newsletter subscribe, webhook, etc.). Fetches the artifact from Mantle, "
        "formats its content as an HTML email, and sends it via the platform email "
        "sender. notify_to falls back to IRIS_NOTIFY_EMAIL; the authorizer falls "
        "back to IRIS_AUTHORIZER_ARTIFACT_ID."
    )
)
async def notify_inbound(
    artifact_id: str,
    workspace_id: str,
    notify_to: str = "",
    authorizer_artifact_id: str = "",
) -> str:
    """Operator notification for any inbound artifact.

    Args:
        artifact_id: ID of the artifact to read and summarize.
        workspace_id: Workspace that owns the artifact.
        notify_to: Recipient email address. Falls back to IRIS_NOTIFY_EMAIL.
        authorizer_artifact_id: Email authorizer to send through. Falls back to
            IRIS_AUTHORIZER_ARTIFACT_ID (the platform email authorizer).
    """
    recipient = notify_to.strip() or os.getenv("IRIS_NOTIFY_EMAIL", "").strip()
    if not recipient:
        return json.dumps({"error": "notify_to not specified and IRIS_NOTIFY_EMAIL not set"})

    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": f"notify_inbound refused: {exc}"})

    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get(
            artifact_url(MANTLE_URI, artifact_id),
            headers=headers,
        )

    if resp.status_code != 200:
        return json.dumps({"error": f"Artifact fetch failed: {resp.status_code} {resp.text[:200]}"})

    artifact = resp.json()
    content_str = artifact.get("content", "")
    context_str = artifact.get("context", "{}")

    # A text body is not a malformed JSON body. Every artifact of a `+json` vendor type renders as
    # plain text by design, and the website leads store exactly that, so a text body is the normal
    # path here rather than an edge case.
    #
    # Text is kept whole and rendered as text; a JSON object renders as a table. Measured against
    # the live corpus, 1 of 20 leads is 709 characters, so a 500-character cut would land on the
    # leads that have the most to say.
    content = None
    if content_str:
        try:
            parsed = json.loads(content_str)
            content = parsed if isinstance(parsed, dict) else content_str
        except (json.JSONDecodeError, TypeError):
            content = content_str
    if content is None:
        content = {}

    # `_context_view`, not a bare parse: the caller's keys sit under `caller` on any artifact
    # mantle minted, so a bare parse reads `source` as "unknown" for 58 of 67 live leads.
    ctx = _context_view(context_str)

    source = ctx.get("source", "unknown")
    subject = _inbound_subject(content, source, artifact_id)

    # A dict becomes a table; text is shown as written. `<pre>` because the body it carries is
    # laid out in lines — collapsing that into a paragraph is how a readable record turns into a
    # run-on. Everything is escaped: this is a stranger's submission being put into HTML.
    if isinstance(content, dict):
        detail = (
            "<table border='1' cellpadding='0' cellspacing='0' style='border-collapse:collapse;'>"
            + "".join(
                f"<tr><td style='padding:4px 8px;font-weight:bold;'>{html.escape(str(k))}</td>"
                f"<td style='padding:4px 8px;'>{html.escape(str(v))}</td></tr>"
                for k, v in content.items()
            )
            + "</table>"
        )
    else:
        detail = (
            "<pre style='font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;"
            "white-space:pre-wrap;margin:0;'>"
            f"{html.escape(str(content))}</pre>"
        )
    body_html = (
        "<html><body style='font-family:sans-serif;'>"
        f"<h2 style='color:#333;'>Inbound: {html.escape(str(source))}</h2>"
        f"{detail}"
        f"<p style='color:#888;font-size:12px;margin-top:16px;'>"
        f"artifact_id: {html.escape(str(artifact_id))} | workspace: {html.escape(str(workspace_id))}"
        "</p></body></html>"
    )

    return await send_email(
        to=recipient,
        subject=subject,
        body_html=body_html,
        authorizer_artifact_id=authorizer_artifact_id,
    )


# ---------------------------------------------------------------------------
# Tool: send_templated_email  (transactional: autoresponder / welcome / receipt)
# ---------------------------------------------------------------------------

class _SafeDict(dict):
    """format_map source that renders missing fields as empty strings."""

    def __missing__(self, key):  # noqa: D401
        return ""


def _as_dict(raw) -> dict:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            val = json.loads(raw)
            return val if isinstance(val, dict) else {}
        except (json.JSONDecodeError, TypeError):
            return {}
    return {}


def _context_view(raw) -> dict:
    """An artifact's context as the caller wrote it, wherever the store put it.

    Mantle stores the caller's keys at the top level, beside the facets the store owns
    (`addressing`, `minted`, `minted_by`, `provenance`, …; `mint_context.with_client_keys`). A
    stored context can also hold them under `caller`, alone or beside some at the top level, and
    there a read that asks for a caller-supplied key at the top level answers nothing. Both shapes
    are live in the same corpus.

    Measured against production:

        newest lead 08c6538d   ctx.source        -> None              (a top-level read)
                               ctx.caller.source -> 'website-contact' (where the value is)

        58 lead artifacts carry a minted context, 9 carry a flat one. Across the whole lattice:
        129 minted, 417 unminted, and every lead field — company, role, interest, email_domain,
        lead_id, marketing_opt_in, received_at, status, type — counts 58 nested against 9 flat.

    Without this view the operator notification reports the source of those 58 leads as "unknown",
    and every other field the website records — company, role, interest, email_domain, lead_id,
    marketing_opt_in — is equally invisible. `_resolve_field` reads the same way, which is how a
    templated email resolves its recipient: the same nesting answers "No valid recipient resolved".

    `notify_inbound` has no production caller — the operator's lead email comes from
    `www.agience.ai/bff/_email_lead`, which reads the BFF's own flat record — so the nesting is a
    latent defect rather than a live one. The tool is reachable by any authenticated MCP caller,
    which is reason enough to read the context correctly.

    Top level wins, and `caller` supplies a key the top level does not hold — the same reading as
    `mint_context.client_view` — so an artifact with no `caller` reads as stored. A key the store
    owns is never lifted out of `caller`: `caller.provenance` is a claim, and lifting it where the
    rung is absent would present the claim as the rung.
    """
    ctx = _as_dict(raw)
    caller = ctx.get("caller")
    if not isinstance(caller, dict) or not caller:
        return ctx
    from mantle.services.mint_context import SERVER_OWNED_KEYS
    return {**{k: v for k, v in caller.items() if k not in SERVER_OWNED_KEYS}, **ctx}


def _resolve_field(spec: str, content: dict, context: dict):
    """Resolve a value spec: ``$.content.x`` / ``$.context.x`` walk the dicts,
    ``$.x`` tries content then context, anything else is a literal."""
    if not isinstance(spec, str) or not spec.startswith("$."):
        return spec
    path = spec[2:]
    if path.startswith("content."):
        return content.get(path[len("content."):], "")
    if path.startswith("context."):
        return context.get(path[len("context."):], "")
    return content.get(path) or context.get(path) or ""


def _render_template(template: str, content: dict, context: dict) -> str:
    """Best-effort ``{field}`` substitution from content+context (content wins)."""
    if not isinstance(template, str):
        return ""
    try:
        return template.format_map(_SafeDict({**context, **content}))
    except (ValueError, IndexError):
        return template


@mcp.tool(
    description=(
        "Send a templated transactional email driven by a triggering artifact "
        "(autoresponder, welcome, receipt, usage warning, etc.). Resolves the "
        "recipient (a literal address or a $.content/$.context path on the "
        "artifact) and renders {field} placeholders in subject/body from the "
        "artifact, then sends via the platform email sender. No token is exposed."
    )
)
async def send_templated_email(
    artifact_id: str,
    workspace_id: str,
    recipient: str,
    subject: str,
    body_html: str,
    authorizer_artifact_id: str = "",
) -> str:
    """Send a transactional email derived from a triggering artifact.

    Args:
        artifact_id: The artifact that triggered this email (e.g. the lead).
        workspace_id: Owning workspace/collection.
        recipient: Target address — a literal, or "$.content.email" /
            "$.context.email" to pull from the artifact.
        subject: Subject line; supports {field} placeholders from the artifact.
        body_html: HTML body; supports {field} placeholders from the artifact.
        authorizer_artifact_id: Email authorizer; falls back to
            IRIS_AUTHORIZER_ARTIFACT_ID.
    """
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": f"send_templated_email refused: {exc}"})

    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get(
            artifact_url(MANTLE_URI, artifact_id),
            headers=headers,
        )
    if resp.status_code != 200:
        return json.dumps({"error": f"Artifact fetch failed: {resp.status_code} {resp.text[:200]}"})

    artifact = resp.json()
    content = _as_dict(artifact.get("content"))
    context = _context_view(artifact.get("context"))

    to = _resolve_field(recipient, content, context)
    if not to or "@" not in str(to):
        return json.dumps({"error": f"No valid recipient resolved from {recipient!r}"})

    return await send_email(
        to=str(to),
        subject=_render_template(subject, content, context),
        body_html=_render_template(body_html, content, context),
        authorizer_artifact_id=authorizer_artifact_id,
    )


# ---------------------------------------------------------------------------
# Tool: send_message
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Send a message via a registered channel adapter (Telegram, Slack, email). "
        "The message is routed through the platform's channel infrastructure."
    )
)
async def send_message(
    channel: str,
    text: str,
    recipient: Optional[str] = None,
    workspace_id: Optional[str] = None,
) -> str:
    """
    Args:
        channel: Channel adapter name (e.g. 'telegram', 'slack', 'email').
        text: Message body text.
        recipient: Target recipient (chat ID, channel name, email address).
        workspace_id: Optional workspace context.
    """
    # Errors are returned as {"error": ...} JSON, matching the success shape, so callers can always
    # json.loads the result.
    if not workspace_id:
        return json.dumps({"error": "workspace_id is required for the MVP Iris send_message flow."})

    payload = {
        "context": {
            "type": "message",
            "direction": "outbound",
            "channel": channel,
            "recipient": recipient,
            "iris": {"delivery": "recorded-only"},
        },
        "content": text,
    }

    # A workspace is an ordinary container artifact, so membership is expressed via `container_id`.
    # Setting it here is not optional: without it the artifact is created top-level, outside the
    # workspace the caller named.
    payload["container_id"] = workspace_id
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient() as client:
        resp = await client.post(
            f"{MANTLE_URI}/artifacts",
            headers=headers,
            json=payload,
            timeout=30,
        )
    if resp.status_code >= 400:
        return json.dumps({"error": f"{resp.status_code} — {resp.text[:300]}"})
    return json.dumps(resp.json(), indent=2)


# ---------------------------------------------------------------------------
# Tool: link_channel
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Link your account on a channel (Slack or Telegram) to Agience, so the assistant answers you there "
        "from what you can read. Give the code the assistant sent you on the channel, and the id "
        "and sealed token of the Key you created for it, sealed to iris (Key: agent the "
        "channel's assistant, sealed_to iris): only iris opens it."
    )
)
async def link_channel(code: str, key_id: str, sealed_key: dict) -> str:
    """
    Args:
        code: The one-time code the assistant sent you on the channel, live for ten minutes.
        key_id: The id of the Key you created for the channel's assistant.
        sealed_key: The Key's token as its create answered it sealed to iris
            (`issued.sealed.token_hash.iris`).
    """
    from agience_chorus.iris import channel_watch as cw
    from agience_chorus.iris.slack_watch import Slack
    from agience_chorus.iris.telegram_watch import Telegram

    channels = [c for c in (Slack(), Telegram()) if not c.missing()]
    if not channels:
        return json.dumps({"error": "no channel adapter is set up on this host"})
    errors = []
    for cfg in channels:                # the code is one channel's; the first that holds it links
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                store = cw.Store(cfg, client)
                linked = await cw.link(store, await cw.Directory().read(store), code, key_id, sealed_key)
            return json.dumps({"linked": linked.get("member"), "channel": cfg.NAME, "key": key_id})
        except LookupError as exc:
            errors.append(str(exc))
        except httpx.HTTPError as exc:
            return json.dumps({"error": "the registry could not be read or written: %s" % exc})
    return json.dumps({"error": next((e for e in errors if e != cw.NO_MATCH), errors[-1])})


# ---------------------------------------------------------------------------
# Tool: get_messages
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Poll a channel adapter for new messages since a given cursor. "
        "Returns message list sorted by time."
    )
)
async def get_messages(
    channel: str,
    cursor: Optional[str] = None,
    limit: int = 20,
    workspace_id: Optional[str] = None,
) -> str:
    """
    Args:
        channel: Channel adapter name (e.g. 'telegram', 'slack').
        cursor: Opaque cursor from a previous call (omit for latest).
        limit: Max messages to return.
    """
    # Errors are returned as {"error": ...} JSON; this tool's success is a JSON array, so callers can
    # always json.loads the result.
    if not workspace_id:
        return json.dumps({"error": "workspace_id is required for the MVP Iris get_messages flow."})

    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})

    # A workspace is a container artifact, so "its artifacts" are its children.
    async with httpx.AsyncClient() as client:
        resp = await client.get(
            artifact_url(MANTLE_URI, workspace_id, "children"),
            headers=headers,
            timeout=30,
        )
    if resp.status_code >= 400:
        return json.dumps({"error": f"{resp.status_code} — {resp.text[:300]}"})

    cards = resp.json() or []
    filtered = []
    for card in cards:
        raw_context = _context_view(card.get("context"))

        card_channel = raw_context.get("channel") or raw_context.get("inbound", {}).get("channel")
        if card_channel != channel:
            continue
        if raw_context.get("type") != "message" and "inbound" not in raw_context:
            continue
        filtered.append(card)

    if cursor:
        filtered = [card for card in filtered if str(card.get("id")) > cursor]

    return json.dumps(filtered[:limit], indent=2)


# ---------------------------------------------------------------------------
# Tool: list_channels
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "List registered channel adapters for the current user. "
        "Returns available channels and their connection status."
    )
)
async def list_channels() -> str:
    channels = [
        {
            "name": "webhook",
            "direction": "inbound",
            "status": "ready",
            "delivery": "card-scoped inbound webhook",
        },
        {
            "name": "workspace-card",
            "direction": "outbound",
            "status": "ready",
            "delivery": "records outbound messages as workspace cards",
        },
    ]
    return json.dumps(channels, indent=2)


# ---------------------------------------------------------------------------
# create_webhook does not exist; no route in this server mints inbound keys.
#
# Inbound-key enforcement itself is live in mantle: `check_inbound_nonce`
# (`mantle/services/dependencies.py`) gates artifact creation for keys flagged
# `requires_nonce`, wired into `POST /artifacts` (`mantle/routers/artifacts_router.py`) — this is how
# the website's lead/subscribe forms post today. There is no mantle route that mints an inbound key
# for a card (no `/artifacts/{id}/inbound-key`), so a tool here cannot hand one out until mantle-side
# minting exists.
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Tool: health_check
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Check the health and availability of a service endpoint. "
        "Returns status, latency, and any error details."
    )
)
async def health_check(
    url: str,
    timeout: int = 10,
) -> str:
    """
    Args:
        url: URL of the service endpoint to check.
        timeout: Max seconds to wait for response.
    """
    raise NotImplementedError(f"health_check is a declared placeholder. url={url}")


# ---------------------------------------------------------------------------
# Tool: list_connections
# ---------------------------------------------------------------------------

@mcp.tool(
    description="List registered service connections and their current status."
)
async def list_connections() -> str:
    raise NotImplementedError("list_connections is a declared placeholder.")


# ---------------------------------------------------------------------------
# Tool: register_endpoint
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Register a service endpoint for routing. "
        "Registered endpoints can be targeted by route_request and proxy_tool."
    )
)
async def register_endpoint(
    name: str,
    url: str,
    protocol: str = "http",
) -> str:
    """
    Args:
        name: Logical name for the endpoint.
        url: Base URL of the service.
        protocol: Protocol type — 'http', 'grpc', 'websocket'.
    """
    raise NotImplementedError(f"register_endpoint is a declared placeholder. name={name}, url={url}")


# ---------------------------------------------------------------------------
# Tool: route_request
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Route an HTTP request to a registered endpoint. "
        "Acts as a platform-aware proxy with auth injection."
    )
)
async def route_request(
    endpoint: str,
    method: str = "GET",
    path: str = "/",
    body: Optional[str] = None,
) -> str:
    """
    Args:
        endpoint: Name of a registered endpoint.
        method: HTTP method — GET, POST, PUT, DELETE.
        path: Request path appended to the endpoint base URL.
        body: Optional request body (JSON string).
    """
    raise NotImplementedError(f"route_request is a declared placeholder. endpoint={endpoint}, path={path}")


# ---------------------------------------------------------------------------
# No shell/subprocess execution
# ---------------------------------------------------------------------------
#
# Iris runs in the container holding `chorus.private.pem`, the RS256 key every persona signs with.
# Do not add a tool that executes caller-supplied commands here: any caller reaching Iris, or any
# prompt injection into an agent wired to Iris, could read that key and forge service JWTs to Mantle
# and Origin. Command/build execution belongs in a separate workload that does not hold the signing
# key, behind an explicit operator entitlement, with argv (no shell), a confined cwd, and resource
# limits.


# ---------------------------------------------------------------------------
# Tool: proxy_tool
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Proxy an MCP tool call through a registered endpoint. "
        "Forwards the tool invocation to a remote MCP server and returns the result."
    )
)
async def proxy_tool(
    endpoint: str,
    tool_name: str,
    arguments: Optional[str] = None,
) -> str:
    """
    Args:
        endpoint: Name of a registered endpoint.
        tool_name: Name of the MCP tool to invoke on the remote server.
        arguments: JSON string of tool arguments.
    """
    raise NotImplementedError(f"proxy_tool is a declared placeholder. endpoint={endpoint}, tool={tool_name}")


# ---------------------------------------------------------------------------
# Tool: fetch_url
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Fetch content from a URL and return it inline. "
        "Useful for reading web pages, API responses, or any HTTP-accessible resource. "
        "Does NOT create an artifact — use create_artifact separately to persist."
    ),
    annotations=ToolAnnotations(readOnlyHint=True, destructiveHint=False),
)
async def fetch_url(
    url: str,
    query: Optional[str] = None,
    format: Optional[str] = "text",
    timeout: int = 30,
    max_length: int = 100000,
) -> str:
    """
    Args:
        url: The URL to fetch.
        query: Optional — extract only content relevant to this query (requires LLM).
        format: Response format — 'text' (default), 'markdown', or 'html'.
        timeout: Max seconds to wait for response.
        max_length: Max characters to return (default 100k, truncates with notice).
    """
    import re

    # The shared egress guard: public addresses only, every redirect hop re-checked, the timeout
    # capped at `_egress.MAX_TIMEOUT` whatever the caller asks, and reading stopped at the byte cap.
    # It blocks, so it runs in a thread.
    try:
        resp = await asyncio.to_thread(
            _egress.fetch, url, timeout=timeout, max_bytes=_FETCH_URL_MAX_BYTES,
            headers={"User-Agent": "Agience/1.0 (Iris)"})
    except _egress.EgressRefused as exc:
        return json.dumps({"error": f"Refused: {exc}", "url": url})
    except _egress.EgressError as exc:
        return json.dumps({"error": f"Request failed: {exc}", "url": url})

    if resp.status >= 400:
        return json.dumps({"error": f"HTTP {resp.status}", "url": url, "body": resp.text()[:500]})

    content_type = resp.content_type
    raw_text = resp.text()

    # Strip HTML tags for text/markdown output
    if format in ("text", "markdown") and "html" in content_type:
        # Basic tag stripping — good enough for inline reading
        raw_text = re.sub(r"<script[^>]*>.*?</script>", "", raw_text, flags=re.DOTALL | re.IGNORECASE)
        raw_text = re.sub(r"<style[^>]*>.*?</style>", "", raw_text, flags=re.DOTALL | re.IGNORECASE)
        raw_text = re.sub(r"<[^>]+>", " ", raw_text)
        raw_text = re.sub(r"\s+", " ", raw_text).strip()
    elif format == "html":
        pass  # Return raw HTML

    # Truncate if needed. A body that stopped at the byte cap is already truncated.
    truncated = resp.truncated
    if len(raw_text) > max_length:
        raw_text = raw_text[:max_length]
        truncated = True

    result: dict = {
        "url": url,
        "status": resp.status,
        "content_type": content_type,
        "length": len(raw_text),
        "content": raw_text,
    }
    if truncated:
        result["truncated"] = True
        result["notice"] = (f"Content truncated to {max_length} characters."
                            if len(raw_text) >= max_length else
                            f"Content truncated at the {_FETCH_URL_MAX_BYTES}-byte fetch cap.")

    # The "extract" agent has no server mapping, so query-driven extraction via
    # fetch_url is not implemented — a caller wanting model dispatch reaches a tekton that offers it
    # directly with a properly configured connection artifact.
    if query and raw_text:
        log.info("fetch_url: query parameter ignored (extract agent not available)")

    return json.dumps(result)


# ---------------------------------------------------------------------------
# Tool: ask_human
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Ask a question to the human operator. Creates a pending question artifact "
        "in the workspace and attempts delivery through available channels: "
        "browser relay (if connected), configured notification channel, or "
        "async artifact (human answers when they return). "
        "Use urgency='blocking' to wait for a response, 'deferred' to continue working."
    ),
)
async def ask_human(
    workspace_id: str,
    question: str,
    options: Optional[list[str]] = None,
    urgency: str = "deferred",
    timeout_seconds: int = 120,
) -> str:
    """
    Args:
        workspace_id: Workspace where the question artifact will be created.
        question: The question text to present to the human.
        options: Optional list of structured answer choices.
        urgency: 'blocking' to wait for an answer, 'deferred' to return immediately.
        timeout_seconds: Max seconds to wait when urgency is 'blocking'.
    """
    # 1. Create a pending-question artifact in the workspace
    question_context = {
        "type": "pending_question",
        "question": question,
        "status": "pending",
    }
    if options:
        question_context["options"] = options

    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": f"ask_human refused: {exc}"})
    async with httpx.AsyncClient(timeout=30) as client:
        create_resp = await client.post(
            f"{MANTLE_URI}/artifacts",
            headers=headers,
            json={
                "workspace_id": workspace_id,
                "content": question,
                "context": json.dumps(question_context),
            },
        )

    if create_resp.status_code >= 400:
        return json.dumps({"error": f"Failed to create question artifact: {create_resp.status_code}"})

    artifact = create_resp.json().get("artifact", create_resp.json())
    artifact_id = artifact.get("id")

    # 2. Check relay presence — is the human connected via browser?
    relay_connected = False
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            relay_resp = await client.get(
                f"{MANTLE_URI}/mcp",
                headers=headers,
                params={"tool": "relay_status"},
            )
            if relay_resp.status_code == 200:
                relay_data = relay_resp.json()
                relay_connected = relay_data.get("connected", False)
    except Exception:
        pass  # Relay check is best-effort

    # 3. Deliver the question
    delivery_method = "artifact_only"

    if relay_connected:
        # Human is online — the artifact creation event will notify them via
        # the WebSocket event stream. The question card appears in their workspace.
        delivery_method = "relay_event"

    # 4. For blocking mode, poll for an answer
    if urgency == "blocking" and relay_connected:
        import time
        deadline = time.time() + timeout_seconds
        poll_interval = 3  # seconds

        while time.time() < deadline:
            await asyncio.sleep(poll_interval)
            try:
                async with httpx.AsyncClient(timeout=10) as client:
                    check_resp = await client.get(
                        artifact_url(MANTLE_URI, workspace_id, "artifacts", artifact_id),
                        headers=headers,
                    )
                if check_resp.status_code == 200:
                    updated = check_resp.json()
                    ctx = updated.get("context", {})
                    if isinstance(ctx, str):
                        ctx = json.loads(ctx)
                    if ctx.get("status") == "answered":
                        return json.dumps({
                            "status": "answered",
                            "answer": ctx.get("answer"),
                            "artifact_id": artifact_id,
                            "delivery_method": delivery_method,
                        })
            except Exception:
                pass

        return json.dumps({
            "status": "timeout",
            "artifact_id": artifact_id,
            "delivery_method": delivery_method,
            "message": f"No answer received within {timeout_seconds}s. Question remains pending.",
        })

    return json.dumps({
        "status": "pending",
        "artifact_id": artifact_id,
        "delivery_method": delivery_method,
        "message": "Question created. Human will see it when they access the workspace.",
    })


# ---------------------------------------------------------------------------
# UI Resources
# ---------------------------------------------------------------------------

@mcp.resource("ui://iris/vnd.agience.host.html")
async def host_viewer_html() -> str:
    """Serve the viewer HTML for vnd.agience.host+json."""
    view_path = pathlib.Path(__file__).parent / "ui" / "application" / "vnd.agience.host+json" / "view.html"
    return view_path.read_text(encoding="utf-8")


@mcp.resource("ui://iris/vnd.agience.mcp-client.html")
async def mcp_client_viewer_html() -> str:
    """Serve the viewer HTML for vnd.agience.mcp-client+json."""
    view_path = pathlib.Path(__file__).parent / "ui" / "application" / "vnd.agience.mcp-client+json" / "view.html"
    return view_path.read_text(encoding="utf-8")


@mcp.resource("ui://iris/vnd.agience.mcp-server.html")
async def mcp_server_viewer_html() -> str:
    """Serve the viewer HTML for vnd.agience.mcp-server+json."""
    view_path = pathlib.Path(__file__).parent / "ui" / "application" / "vnd.agience.mcp-server+json" / "view.html"
    return view_path.read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# Standard server interface (used by _host and standalone)
# ---------------------------------------------------------------------------

def create_server_app():
    """Return the Iris ASGI app with verified middleware and startup hooks."""
    return create_iris_app()


async def server_startup() -> None:
    """Run Iris startup tasks. The trust map is on disk; nothing to fetch. The Slack and Telegram channel
    adapters start here when each is turned on (`slack_watch.start`, `telegram_watch.start`); they
    never fail the boot."""
    await _auth.startup()
    try:
        from agience_chorus.iris import slack_watch, telegram_watch

        slack_watch.start()
        telegram_watch.start()
    except Exception:  # noqa: BLE001
        log.warning("iris: a channel adapter failed to start", exc_info=True)


# ---------------------------------------------------------------------------
# Tool: call_mcp_server — reach an MCP server a person added
# ---------------------------------------------------------------------------

#: What a person's MCP server may be asked through the platform: discovery, reading, calling.
_RELAYED_METHODS = frozenset({"tools/list", "tools/call", "resources/list", "resources/read",
                              "prompts/list", "prompts/get"})
_MCP_SERVER_TYPE = "application/vnd.agience.mcp-server+json"
#: What runs the server, so it needs `invoke` on its card; the rest only reads what it offers.
_INVOKING_METHODS = frozenset({"tools/call", "prompts/get"})


def _mcp_rpc_result(resp: "_egress.Response") -> dict:
    """The JSON-RPC result out of a JSON or event-stream answer; an error is raised."""
    payload = None
    text = resp.text()
    if "text/event-stream" in (resp.content_type or ""):
        for line in text.splitlines():
            if line.startswith("data:"):
                try:
                    cand = json.loads(line[5:].strip())
                except ValueError:
                    continue
                if isinstance(cand, dict) and ("result" in cand or "error" in cand):
                    payload = cand
    else:
        try:
            payload = json.loads(text)
        except ValueError:
            payload = None
    if not isinstance(payload, dict):
        raise _egress.EgressError("the server's answer is not JSON-RPC")
    if "error" in payload:
        raise _egress.EgressError("the server answered an error: %s" % json.dumps(payload["error"])[:300])
    return payload.get("result") or {}


def _mcp_exchange(endpoint: str, method: str, params: dict, auth: Optional[str]) -> dict:
    """initialize → notifications/initialized → `method`, each POST through the egress guard."""
    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    if auth:
        headers["Authorization"] = f"Bearer {auth}"

    def rpc(rid, m, p):
        return json.dumps({"jsonrpc": "2.0", "id": rid, "method": m, "params": p}).encode()

    init = _egress.post(endpoint, rpc(1, "initialize", {
        "protocolVersion": "2025-06-18", "capabilities": {},
        "clientInfo": {"name": "agience-iris", "version": "1"}}), headers=headers)
    if init.status >= 400:
        raise _egress.EgressError(f"the server refused initialize ({init.status})")
    session = (init.headers or {}).get("mcp-session-id")
    if session:
        headers["mcp-session-id"] = session
    _egress.post(endpoint, json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}).encode(),
                 headers=headers)
    resp = _egress.post(endpoint, rpc(2, method, params or {}), headers=headers)
    if resp.status >= 400:
        raise _egress.EgressError(f"the server answered {method} with {resp.status}")
    return _mcp_rpc_result(resp)


async def _server_auth(client: httpx.AsyncClient, context: dict, server_artifact_id: str,
                       endpoint: str, headers: Optional[dict] = None) -> Optional[str]:
    """The one place a server artifact's credential is read, so where it lives can change here alone
    (later, secrets become their own artifact that servers reference).

    Now: the `access_key` sealed on the server artifact itself, which travels with the artifact to
    whoever it is shared with; or a referenced secret (`transport.secret_id`), released for this
    endpoint only, and only if the credential names it (review 10, R1)."""
    key = context.get("access_key")
    if isinstance(key, str) and key.strip():
        return key.strip()
    secret_id = (context.get("transport") or {}).get("secret_id")
    if secret_id:
        return await _fetch_secret_material(client, secret_id, server_artifact_id, headers, endpoint=endpoint)
    return None


def _server_endpoint(context: dict) -> str:
    """The server's MCP endpoint from its card: an HTTP transport, never a command to run here."""
    transport = context.get("transport") or {}
    kind = transport.get("type") or ("http" if context.get("url") else "")
    if kind != "http":
        raise _egress.EgressRefused(
            f"this server's transport is {kind or 'unset'}; the platform reaches HTTP servers only "
            "(a command runs on the machine that hosts it, through a relay)")
    endpoint = (transport.get("well_known") or context.get("url") or "").strip()
    if not endpoint:
        raise _egress.EgressRefused("this server's card names no endpoint")
    if endpoint.endswith(".json"):
        # A discovery document: it names the MCP endpoint.
        doc = json.loads(_egress.fetch(endpoint, max_bytes=200_000).text() or "{}")
        endpoint = str(doc.get("endpoint") or doc.get("url") or doc.get("mcp") or "").strip()
        if not endpoint:
            raise _egress.EgressRefused("the server's discovery document names no endpoint")
    return endpoint


@mcp.tool(
    description=(
        "Run one tool on an MCP server a person added as an artifact: `tools/call` with `tool` and "
        "its `arguments`, as `call_mcp_server` sends it (the same egress guard, the server's own key, "
        "never the caller's credential). A workflow's \"Use a server tool\" step runs this."
    ),
    annotations=ToolAnnotations(openWorldHint=True),
)
async def use_server_tool(server_artifact_id: str, tool: str, arguments: Optional[dict] = None) -> str:
    """Runs through `op.mcp.call`: the tekton's handler takes the need `{name, arguments}` and calls
    the server through `call_mcp_server`, so the guarded `tools/call` is the one code path. The
    answer is the tool's own result (content, structuredContent, isError), so a workflow step reads
    the tool's output and its isError; a refusal is `call_mcp_server`'s error as it gave it."""
    from agience_chorus.iris.comms.mcp_tekton import mcp_handler

    answers: list = []

    def call_tool(server_id, name, args, *, user_id="organon"):
        answer = asyncio.run(call_mcp_server(server_id, "tools/call",
                                             {"name": name, "arguments": args or {}}))
        answers.append(answer)
        result = (json.loads(answer) or {}).get("result")
        return (result or {}).get("content", []) if isinstance(result, dict) else []

    handler = mcp_handler(call_tool, server_id=server_artifact_id)
    evidence = await asyncio.to_thread(handler, {"name": tool, "arguments": arguments or {}})
    if answers:
        try:
            result = (json.loads(answers[-1]) or {}).get("result")
        except (TypeError, ValueError, AttributeError):
            result = None
        return json.dumps(result) if isinstance(result, dict) else answers[-1]
    return json.dumps({"error": evidence.get("detail") or "no MCP server named", "status": 400})


def _unrelayed(method: str) -> Optional[str]:
    """The refusal of a method the platform does not relay, before anything is read; None for one it does."""
    if method in _RELAYED_METHODS:
        return None
    return json.dumps({"error": f"method {method!r} is not relayed; one of {sorted(_RELAYED_METHODS)}"})


@mcp.tool(
    description=(
        "Send one MCP request (tools/list, tools/call, resources/list, resources/read, "
        "prompts/list, prompts/get) to an MCP server a person added as an artifact, and return its "
        "result. The server artifact is read as the caller, so only a caller who can read it reaches "
        "the server. Only an HTTP endpoint is reached, through the platform's egress guard (no "
        "private or local addresses, no redirects). The caller's Agience credential is never sent "
        "to the server; a server's own key is sealed with the server artifact, or named as a secret artifact (`transport.secret_id`)."
    ),
    annotations=ToolAnnotations(openWorldHint=True),
)
async def call_mcp_server(server_artifact_id: str, method: str, params: Optional[dict] = None) -> str:
    if _unrelayed(method):
        return _unrelayed(method)
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": f"call_mcp_server refused: {exc}"})
    return await call_server(headers, server_artifact_id, method, params)


async def call_server(headers: dict, server_artifact_id: str, method: str, params: Optional[dict] = None) -> str:
    """`call_mcp_server` as the principal `headers` carry: the caller's delegation, or a grant key a
    person issued (the Slack channel adapter's, `slack_watch`). The card is read, `invoke` checked and
    the key released as that principal."""
    if _unrelayed(method):
        return _unrelayed(method)
    async with httpx.AsyncClient(timeout=20) as client:
        resp = await client.get(artifact_url(MANTLE_URI, server_artifact_id), headers=headers)
        if resp.status_code == 404:
            return json.dumps({"error": "no such MCP server, or the caller cannot read it", "status": 404})
        resp.raise_for_status()
        card = resp.json()
        if card.get("content_type") != _MCP_SERVER_TYPE:
            return json.dumps({"error": f"artifact {server_artifact_id} is not an MCP server", "status": 400})
        # Reading a server's card shows what it offers; running it is `invoke`. 2026-10-21: a card
        # shared to be seen also let its reader call every tool on the server.
        if method in _INVOKING_METHODS:
            may = await client.get(f"{MANTLE_URI}/grants/my-access", headers=headers,
                                   params={"resource_id": server_artifact_id, "action": "invoke"})
            if may.status_code != 200 or not may.json().get("allowed"):
                return json.dumps({"error": "you may read this MCP server but not run it (invoke)", "status": 403})
        context = _as_dict(card.get("context"))
        try:
            endpoint = _server_endpoint(context)
        except _egress.EgressRefused as exc:
            return json.dumps({"error": str(exc), "status": 403})
        except (_egress.EgressError, ValueError) as exc:
            return json.dumps({"error": str(exc), "status": 503})
        try:
            auth = await _server_auth(client, context, server_artifact_id, endpoint, headers)
        except SecretUnavailable as exc:
            return json.dumps({"error": str(exc), "status": 403})
    try:
        result = await asyncio.to_thread(_mcp_exchange, endpoint, method, params or {}, auth)
    except _egress.EgressRefused as exc:
        return json.dumps({"error": str(exc), "status": 403})
    except (_egress.EgressError, ValueError) as exc:
        return json.dumps({"error": str(exc), "status": 503})
    return json.dumps({"result": result})


# ---------------------------------------------------------------------------
# Self-registration: this persona owns its registration.
# The host holds no roster — it calls each persona's register(). `PERSONA` is the
# single source of truth for {name, role, endpoint}; register() self-registers
# with Mantle (server record) + the crystal gateway (owned types).
# ---------------------------------------------------------------------------
PERSONA = {
    "name": "iris",
    "kind": "tekton",
    "role": "Routing & Communication",
    "endpoint": "/iris/mcp",
    "client_id": IRIS_CLIENT_ID,
}


def register(register_fn) -> bool:
    """Self-register this persona (server + owned types). True on success."""
    return register_fn(
        name=PERSONA["name"],
        role=PERSONA["role"],
        endpoint=PERSONA["endpoint"],
        client_id=PERSONA["client_id"],
        server_file=__file__,
    )


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    log.info("Starting agience-server-iris — transport=%s port=%s", MCP_TRANSPORT, MCP_PORT)
    if MCP_TRANSPORT == "streamable-http":
        import uvicorn
        uvicorn.run(create_server_app(), host=MCP_HOST, port=MCP_PORT)
    else:
        mcp.run()
