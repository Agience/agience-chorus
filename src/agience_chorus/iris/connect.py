"""Connecting a source: a person's consent at a provider, turned into sources in their Inbox.

The person picks a provider's kinds in the app, which asks `consent_url` for the provider's
consent page, built from the platform's own client for that provider and the PKCE challenge the
app made. The provider sends the person back with a code, and `connect` exchanges it (with the
app's verifier) and writes, on the person's own delegation:

    credential  (vnd.agience.credential+json)  their token, released for `allowed_endpoints` only
    authorizer  (vnd.agience.authorizer+json)  the platform client it was given to, and the credential
    source      (vnd.agience.source+json)      one per kind, reading through the authorizer into `into`

A refresh token is released only for the provider's token URL, where it mints an access token
with the platform client; a token that does not expire is released only for the API URLs its
kinds read (`sources.READS`). No token reaches the person's client, and none is logged.

A platform client is `{"client_id", "client_secret", "authorize_url", "token_url"}`, with any
`authorize_params` the provider needs (Google's `access_type=offline`, so it gives a refresh
token), and, where its provider differs from the common form, where the scopes go and where the
tokens come back: `scope_param` (default `scope`; Slack asks a person's own scopes under
`user_scope`), `scope_separator` (default a space; Slack's is a comma) and `tokens_at`, the key of
the answer the tokens sit under (Slack's `authed_user`; default the answer itself). Where the
client is kept is the caller's: `connect` takes it whole. A client with a `revoke_url` has its
credential also released there, for `disconnect`. The revoke is an RFC 7009 request (a form POST of
`token`, as Google's and Slack's take) unless the client's `revoke_request` says otherwise:
`method`, `body` (`form` or `json`), `token_field`, and `client_auth`, the client's own id and secret
as basic auth (GitHub's grant delete is `DELETE`, `json`, `access_token`, `client_auth`).

`disconnect` undoes a connect from any of its sources: it revokes the token at the provider, then
deletes the credential, the authorizer, every source reading through it and the timer that reads
each (a timer whose card is gone is dropped at its next firing), and, when asked, every item those
sources wrote. A token the provider did not take back is kept, with everything else, so the
disconnect can be tried again: deleting it would leave a live grant at the provider that nothing
here could revoke any more.
"""
from __future__ import annotations

import ipaddress
import json
from typing import Awaitable, Callable, Dict, List, Sequence
from urllib.parse import urlencode, urlsplit

import httpx

from agience_chorus.iris import sources

CREDENTIAL_TYPE = "application/vnd.agience.credential+json"
AUTHORIZER_TYPE = "application/vnd.agience.authorizer+json"
SOURCE_TYPE = sources.SOURCE_TYPE


class Refused(ValueError):
    """A connect that cannot go on, in words the person can act on."""


def _returns_safely(uri: str) -> bool:
    """True for an https address, or an http one on this machine's loopback (RFC 8252 7.3)."""
    parts = urlsplit(uri)
    if parts.scheme == "https":
        return bool(parts.hostname)
    if parts.scheme != "http" or not parts.hostname:
        return False
    if parts.hostname == "localhost":
        return True
    try:
        return ipaddress.ip_address(parts.hostname).is_loopback
    except ValueError:
        return False


def consent_url(client: dict, scopes: Sequence[str], redirect_uri: str, code_challenge: str,
                state: str) -> str:
    """The provider's consent page for `scopes`, sending the person back to `redirect_uri` with a
    code only the holder of the challenge's verifier can exchange."""
    if not _returns_safely(redirect_uri):
        raise Refused("the consent must come back to this app over https")
    if not (code_challenge and state):
        raise Refused("a consent needs its PKCE challenge and its state")
    params = dict(client.get("authorize_params") or {})
    params.update({"response_type": "code", "client_id": client["client_id"],
                   "redirect_uri": redirect_uri, "state": state,
                   client.get("scope_param") or "scope": (client.get("scope_separator") or " ").join(scopes),
                   "code_challenge": code_challenge, "code_challenge_method": "S256"})
    return "%s?%s" % (client["authorize_url"], urlencode(params))


async def exchange(http: httpx.AsyncClient, client: dict, code: str, code_verifier: str,
                   redirect_uri: str) -> dict:
    """The provider's tokens for `code`: a refresh token, or an access token that does not expire."""
    r = await http.post(client["token_url"], headers={"Accept": "application/json"}, data={
        "grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri,
        "client_id": client["client_id"], "client_secret": client["client_secret"],
        "code_verifier": code_verifier}, timeout=15)
    answer = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    tokens = answer.get(client["tokens_at"]) if client.get("tokens_at") else answer
    tokens = tokens if isinstance(tokens, dict) else {}
    if r.status_code >= 400 or not (tokens.get("refresh_token") or tokens.get("access_token")):
        raise Refused("the provider did not accept the consent (%s); start the connect again"
                      % (answer.get("error") or r.status_code))
    return tokens


async def _create(http: httpx.AsyncClient, mantle: str, headers: dict, into: str,
                  content_type: str, context: dict, content: dict) -> str:
    r = await http.post("%s/artifacts" % mantle.rstrip("/"), headers=headers, json={
        "container_id": into, "content_type": content_type,
        "context": json.dumps(dict(context, content_type=content_type)),
        "content": json.dumps(content)})
    r.raise_for_status()
    return str(r.json()["id"])


async def connect(http: httpx.AsyncClient, mantle: str, headers: dict, *, provider: str,
                  label: str, client: dict, client_ref: str, kinds: Sequence[dict], into: str,
                  code: str, code_verifier: str, redirect_uri: str) -> List[Dict[str, str]]:
    """Exchange the consent's code and write the person's credential, authorizer and a source of
    each kind into `into`, on their delegation (`headers`). `client_ref` is how the authorizer
    names the platform client. Answers the sources, `{id, title}` each."""
    unknown = [k.get("kind") for k in kinds if k.get("kind") not in sources.ADAPTERS]
    if not kinds or unknown:
        raise Refused("nothing to connect, or kinds no source reads: %s" % unknown)
    tokens = await exchange(http, client, code, code_verifier, redirect_uri)
    refresh = tokens.get("refresh_token")
    reads = sorted({url for k in kinds for url in sources.READS.get(k["kind"], ())})
    revoke = [client["revoke_url"]] if client.get("revoke_url") else []
    credential = await _create(http, mantle, headers, into, CREDENTIAL_TYPE, {
        "title": "%s account" % label, "label": "%s account" % label, "provider": provider,
        "kind": "refresh_token" if refresh else "access_token",
        "allowed_endpoints": ([client["token_url"]] if refresh else reads) + revoke,
    }, {"value": refresh or tokens["access_token"]})
    held = ({"refresh_token_artifact_id": credential, "token_endpoint": client["token_url"],
             "client_id": client["client_id"]} if refresh else {"token_artifact_id": credential})
    authorizer = await _create(http, mantle, headers, into, AUTHORIZER_TYPE,
                               {"title": "%s account" % label},
                               dict(held, provider=provider, client=client_ref,
                                    scopes=" ".join(tokens.get("scope", "").split())))
    made = []
    for k in kinds:
        title = str(k.get("label") or k["kind"])
        made.append({"id": await _create(http, mantle, headers, into, SOURCE_TYPE, {"title": title},
                                         {"kind": k["kind"], "authorizer": authorizer, "into": into}),
                     "title": title})
    return made


TIMER_TYPE = "application/vnd.agience.timer+json"

#: `release(credential_id, authorizer_id, endpoint)`: the credential's token, released for
#: `endpoint` only (`agience_chorus._secrets`).
Release = Callable[[str, str, str], Awaitable[str]]


def _json(value) -> dict:
    return sources._json(value)


async def _children(http: httpx.AsyncClient, mantle: str, headers: dict, container: str,
                    content_type: str) -> List[dict]:
    found, cursor = [], None
    while True:
        r = await http.get("%s/artifacts/%s/children" % (mantle.rstrip("/"), container), headers=headers,
                           params={"content_type": content_type, **({"cursor": cursor} if cursor else {})})
        r.raise_for_status()
        body = r.json()
        items = body.get("items") if isinstance(body, dict) else body
        found += [a for a in (items or []) if isinstance(a, dict)]
        cursor = body.get("next_cursor") if isinstance(body, dict) else None
        if not cursor:
            return found


async def revoke(http: httpx.AsyncClient, client: dict, token: str, hint: str) -> None:
    """Revoke `token` at the provider, by the client's `revoke_request` (RFC 7009 by default). A
    token, or a grant, the provider no longer knows is revoked."""
    how = client.get("revoke_request") or {}
    method = str(how.get("method") or "POST").upper()
    fields = {str(how.get("token_field") or "token"): token}
    if not how:
        fields.update(token_type_hint=hint, client_id=client["client_id"])
    send = {"json": fields} if how.get("body") == "json" else {"data": fields}
    auth = (client["client_id"], client["client_secret"]) if how.get("client_auth") else None
    r = await http.request(method, client["revoke_url"], headers={"Accept": "application/json"},
                           timeout=15, auth=auth, **send)
    answer = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if (r.status_code == 400 and answer.get("error") == "invalid_token") or \
            (r.status_code == 404 and method == "DELETE"):
        return
    if r.status_code >= 400 or answer.get("ok") is False:
        raise Refused("the provider did not take the account back (%s); nothing was removed, so "
                      "try again" % (answer.get("error") or r.status_code))


async def disconnect(http: httpx.AsyncClient, mantle: str, headers: dict, source_id: str, *,
                     client: Callable[[str], Awaitable[dict]], release: Release,
                     remove_items: bool = False) -> Dict[str, object]:
    """Disconnect the account `source_id` reads through, on the person's delegation (`headers`).
    `client(ref)` is the platform client the authorizer names. Answers what was removed."""
    base = mantle.rstrip("/")

    async def get(artifact_id: str) -> dict:
        r = await http.get("%s/artifacts/%s" % (base, artifact_id), headers=headers)
        r.raise_for_status()
        return r.json()

    conf = _json((await get(source_id)).get("content"))
    authorizer_id, into = str(conf.get("authorizer") or ""), str(conf.get("into") or "")
    if not (authorizer_id and into):
        raise Refused("this is not a connected source")
    held = _json((await get(authorizer_id)).get("content"))
    credential = str(held.get("refresh_token_artifact_id") or held.get("token_artifact_id") or "")
    platform = await client(str(held.get("client") or ""))
    if not platform.get("revoke_url"):
        raise Refused("this provider gives no way to take an account back from here; revoke the "
                      "app's access in your account at the provider, then remove the source")
    if credential:
        token = await release(credential, authorizer_id, platform["revoke_url"])
        await revoke(http, platform, token,
                     "refresh_token" if held.get("refresh_token_artifact_id") else "access_token")

    reading = [a for a in await _children(http, mantle, headers, into, SOURCE_TYPE)
               if str(_json(a.get("content")).get("authorizer") or "") == authorizer_id]
    source_ids = {str(a["id"]) for a in reading} | {source_id}
    timers = [str(a["id"]) for a in await _children(http, mantle, headers, into, TIMER_TYPE)
              if str((_json(_json(a.get("context")).get("timer")).get("target") or {}).get("artifact_id") or "")
              in source_ids]
    items: List[str] = []
    if remove_items:
        items = [str(a["id"]) for a in await _children(http, mantle, headers, into, sources.MESSAGE_TYPE)
                 if str(_json(a.get("context")).get("source") or "") in source_ids]
    gone = timers + sorted(source_ids) + [authorizer_id] + ([credential] if credential else []) + items
    for artifact_id in gone:
        r = await http.delete("%s/artifacts/%s" % (base, artifact_id), headers=headers)
        if r.status_code not in (200, 202, 204, 404):
            r.raise_for_status()
    return {"revoked": bool(credential), "sources": sorted(source_ids), "timers": timers,
            "authorizer": authorizer_id, "credential": credential or None, "items": len(items)}
