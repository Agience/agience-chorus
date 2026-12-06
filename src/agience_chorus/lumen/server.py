"""
agience-server-lumen — MCP Server
====================================
Lumen (wisdom & inference — reasoning, learning, curriculum, consolidation,
illumination): synthesis, coordination, evaluation, training feedback.
A tekton — the wisdom/inference condensor in the chorus (the tekton standard
library); its tools are organons, invoked by condensation
(OPERATOR-ARCHITECTURE §12).

Lumen is the wisdom/inference tekton of chorus (a tekton is a chorus
member — the craftsman, the operators of one domain). It handles the
reasoning layer — synthesizing information from multiple sources,
coordinating multi-step workflows, evaluating outputs, and collecting
training feedback. It is the orchestration engine that ties retrieval,
analysis, and action into coherent results.

Pipeline position: Reasoning & workflow execution.

Tools
-----
  synthesize             — Grounded evidence: retrieve (op.retrieve on sage, under the caller's
                            grants) → {answer, citations, refusal} — cited extracts or refused
  run_workflow           — Execute a defined multi-step workflow
  execute_transform      — Dispatch a Transform artifact by its run.type (mcp-tool/transform-ref/workflow)
  chain_tasks            — Chain MCP tool calls sequentially, through Crystal's /personas routes
  schedule_action        — Stub: awaits a live scheduler/executor (nothing fires deferred actions)
  evaluate_output        — Stub: awaits a grounded verifier (a judge model would grade from inside; overlap ≠ quality)
  submit_feedback        — Record a human judgment as an append-only feedback artifact
  install_package        — Install a package artifact's contents and server deps into a workspace
  export_package         — Populate a package manifest's contents from workspace artifacts

Auth
----
  Service identity loaded once by the chorus host (chorus.private.pem).
  Every outbound call here runs as the caller: `_auth.require_user_headers` is the
  only header path and this persona never signs a platform JWT of its own — the
  siblings that do reach it through `_auth.headers()`. No token exchange with
  Origin, no PLATFORM_INTERNAL_SECRET. Inbound delegation JWTs verified against
  Mantle's inline JWKS in the platform authority manifest.

  MANTLE_URI ⬩ Base URI of the Mantle backend

Transport
---------
  MCP_TRANSPORT=streamable-http (default for Agience)
  MCP_HOST=0.0.0.0
  MCP_PORT=8088
"""

from __future__ import annotations

import asyncio
import json
from urllib.parse import quote
import logging
import os
import pathlib
import uuid
from typing import Any, Optional

import httpx
from agience_chorus._tool_errors import PersonaMCP
from prism.trust import (
    ServerAuth as _AgienceServerAuth,
    MissingDelegationError,
)


# Lumen never loads sage's module in-process. The retrieval call is a reach to sage's served
# `op.retrieve` (`_reach_retrieve`, below), inactive by default with an honest empty degrade — lumen
# stays deployable without sage's source on disk beside it, which is what persona isolation requires.

# ── the grounding budget: a wire constant, duplicated by value and never imported ──────────────────────
# These env vars are named `LUMEN_*` because the budget is lumen's — the finite context window of
# lumen's own observer. sage's `retrieval.py:34-35` reads the same env var names with the same
# fallback defaults, so the two personas cannot disagree at runtime without disagreeing on the env
# var itself: the env var is the single source, and only the fallback default is duplicated by value,
# identically, in both places (the pattern `ember/person.py::_USER_NS` sets for a value that must
# agree across a boundary that must not be imported). sage trims its own copy of the extract for its
# own purpose; `sage/retrieval.py:98-108` and `_grounded_body` below are near-verbatim today, a
# separate duplication from the budget constants.
GROUNDING_CHAR_BUDGET: int = int(os.getenv("LUMEN_GROUNDING_CHARS", "7000"))
PER_DOC_CHAR_CAP: int = int(os.getenv("LUMEN_GROUNDING_PER_DOC_CHARS", "1400"))

# ── the retrieval reach: dark by default ───────────────────────────────────────────────────────────────
# A host wires this by setting `server._RETRIEVE_REACH` to a callable `(query, token) -> [evidence dicts]`
# — normally one that places a need on `op.retrieve` over the ground plane (`sage.reach_provider`
# serves exactly that capability at `RETRIEVE_CAP`). Unset, the corpus leg does not run and reports
# that; it never fabricates evidence, and it does not depend on sage's file being next to lumen's.
_RETRIEVE_REACH = None

log = logging.getLogger("agience-server-lumen")
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper(), format="%(asctime)s %(levelname)s - %(name)s - %(message)s")

MANTLE_URI: str = os.getenv("MANTLE_URI", "http://localhost:8081").rstrip("/")
ORIGIN_URI: str = os.getenv("ORIGIN_URI", "http://localhost:8080").rstrip("/")
#: The gateway. `POST /artifacts/{id}/op/{name}` is served by CRYSTAL, not Mantle — the
#: operation surface relocated there, and `mantle/main.py` states outright that there is no
#: second gateway in front of it. Three call sites below still addressed MANTLE_URI and got a
#: 404; corrected 2026-08-25. The deploy compose already defines CRYSTAL_URI.
CRYSTAL_URI: str = os.getenv("CRYSTAL_URI", "http://localhost:8085").rstrip("/")
LUMEN_CLIENT_ID: str = "agience-server-lumen"
MCP_TRANSPORT: str = os.getenv("MCP_TRANSPORT", "streamable-http")
MCP_HOST: str = os.getenv("MCP_HOST", "0.0.0.0")
MCP_PORT: int = int(os.getenv("MCP_PORT", "8088"))

_auth = _AgienceServerAuth(LUMEN_CLIENT_ID, MANTLE_URI)


# ---------------------------------------------------------------------------
# Auth wrappers (delegated to prism.trust.ServerAuth)
# ---------------------------------------------------------------------------


# Lumen has no function that resolves the persona's platform JWT for a caller-chosen resource. Every
# mantle call in this module is reached from an MCP tool with a caller-supplied `workspace_id` or
# `artifact_id`, so it uses the caller's own verified delegation — never the shared
# `chorus.private.pem` platform identity applied to a caller-chosen resource. If a genuinely
# principal-less path appears (one with no caller-supplied resource id, as ophan's Stripe webhook
# has), add an explicit `_platform_request` helper for that path rather than a flag on the
# fail-closed path below — a boolean cannot express "this path is exempt" to the call-graph check in
# `tests/test_no_service_identity_on_caller_ids.py`.


def _get_delegation_user_id() -> str:
    return _auth.get_delegation_user_id()


def _require_user_headers() -> dict[str, str]:
    """Headers carrying the caller's verified delegation JWT — fails closed.

    The only header helper in this module. Raises `MissingDelegationError`
    (`prism/trust/server_auth.py`) rather than falling back to lumen's
    platform JWT — there is no fallback to fall back to (see
    tests/test_no_service_identity_on_caller_ids.py).
    """
    return _auth.require_user_headers()


def _require_caller_headers() -> dict[str, str]:
    """Headers for a call to ANOTHER persona through Crystal: a grant key the caller sent, and
    nothing else.

    Lumen never receives or forwards a person's own token (review 11, H3): a person reaches each
    persona only through the delegation Origin narrows to that persona, which the facet obtains.
    Lumen's own delegation is addressed to Lumen and every other persona refuses it. So for a
    person's request, a call to another persona fails closed here.
    """
    token = _auth.request_caller_token.get("")
    if not token:
        raise MissingDelegationError(
            "a person's request is not passed on to another persona: each persona takes only the "
            "delegation Origin narrows to it, which the facet obtains; call with a grant key to "
            "run a cross-persona workflow")
    return {"Authorization": f"Bearer {token}"}


async def _caller_headers_to(server: str) -> dict[str, str]:
    """Headers for a call to persona `server` through Crystal: a grant key the caller sent, or, for
    a person, the delegation Origin narrows to `server` by a per-hop exchange of Lumen's own
    (review 12; Origin allows Lumen to Sage). Nothing else, and never a person's own token."""
    if _auth.request_caller_token.get(""):
        return _require_caller_headers()
    from agience_chorus import _hop
    tok = await _hop.exchange(_auth, ORIGIN_URI, str(server).strip())
    if not tok:
        raise MissingDelegationError(
            f"a person's request reaches {server} only by a hop Origin allows (Lumen to Sage); "
            f"none was made; call with a grant key to run a cross-persona workflow")
    return {"Authorization": f"Bearer {tok}"}


def _delegation_token() -> str:
    """The raw verified delegation JWT for this request, or "" when absent."""
    return _auth.request_user_token.get("")


mcp = PersonaMCP(
    "agience-server-lumen",
    instructions=(
        "You are Lumen, the Agience wisdom & inference server. "
        "Use Lumen to synthesize information from multiple sources, "
        "coordinate multi-step workflows, evaluate output quality, "
        "and collect training feedback for continuous improvement."
    ),
)

from mantle.clients.artifact_helpers import artifact_url, register_types_manifest
from agience_chorus.lumen import timers as _timers
from agience_chorus.lumen import inbox as _inbox
from agience_chorus.lumen import connection as _connection
from agience_chorus.lumen import reconcile as _reconcile
from agience_chorus.lumen import runs as _runs
from agience_chorus.lumen import lineage as _lineage
from agience_chorus._secrets import SecretUnavailable as _SecretUnavailable, use_secret as _use_secret
register_types_manifest(mcp, "lumen", __file__)


# ---------------------------------------------------------------------------
# Tool: synthesize
# ---------------------------------------------------------------------------

def _grounded_extract(evidence: list[dict]) -> tuple[str, list[str]]:
    """Assemble the grounded answer body from evidence, under the organon's budget.

    Walks evidence in rank order, caps each extract at the retrieval organon's
    PER_DOC_CHAR_CAP and stops at GROUNDING_CHAR_BUDGET — the same finite-context
    budget op.retrieve declares (no new constants here). Returns (text, cited ids).
    """
    blocks: list[str] = []
    cited: list[str] = []
    spent = 0
    for i, e in enumerate(evidence, 1):
        head = (e.get("title") or "").strip() or f"artifact {str(e.get('id', ''))[:8]}"
        body = (e.get("content") or "").strip()[:PER_DOC_CHAR_CAP]
        block = f"[{i}] {head}\n{body}".strip()
        if spent and spent + len(block) > GROUNDING_CHAR_BUDGET:
            break
        blocks.append(block)
        spent += len(block)
        if e.get("id"):
            cited.append(str(e["id"]))
    return "\n\n".join(blocks), cited


async def _retrieve_on_sage(query: str, findings: list[str]) -> list[dict]:
    """op.retrieve on sage (`sage.server.retrieve`) through Crystal. Fail-soft: why it found nothing
    is recorded in `findings`."""
    try:
        headers = await _caller_headers_to("sage")
    except MissingDelegationError as exc:
        findings.append(f"op.retrieve on sage skipped: {exc}")
        return []
    try:
        async with httpx.AsyncClient() as client:
            answer = await _call_server_tool(client, "sage", "retrieve", {"query": query, "k": 6},
                                             headers=headers, timeout=30)
    except Exception as exc:
        findings.append(f"op.retrieve on sage failed ({type(exc).__name__})")
        return []
    text = ((answer or {}).get("content") or [{}])[0].get("text") or "{}"
    try:
        payload = json.loads(text)
    except ValueError:
        findings.append("op.retrieve on sage answered something that is not JSON")
        return []
    if payload.get("error"):
        findings.append(f"op.retrieve on sage refused: {payload['error']}")
        return []
    return [h for h in payload.get("evidence") or [] if isinstance(h, dict)]


@mcp.tool(
    description=(
        "The evidence for a question: the artifacts that bear on it, retrieved on sage under "
        "the caller's grants and/or cited explicitly, returned as numbered extracts with their "
        "ids — {answer, citations, refusal, pairs}. Each pair of cited artifacts is labelled "
        "inside (a recorded root or collection joins them) or outside (coincidence). Writes nothing of its own: cited or refused, never "
        "fabricated. No models; a written answer is an LLM connection's job."
    )
)
async def synthesize(
    input: str,
    artifact_ids: Optional[list[str]] = None,
    workspace_id: Optional[str] = None,
    model: str = "gpt-4o-mini",
) -> str:
    """
    Args:
        input: Question, prompt, or synthesis instruction.
        artifact_ids: Optional list of card IDs to use as explicit grounding context.
        workspace_id: Optional workspace for scoping cited-artifact fetches.
        model: Retained for signature stability; ignored — synthesis is grounded.
    """
    _ = model  # synthesis assembles its answer from grounded operators
    findings: list[str] = []   # computed facts about legs that could not run
    evidence: list[dict] = []

    token = _delegation_token()

    # (a) explicit grounding: fetch the cited artifacts. Caller-supplied ids ⇒
    #     the caller's own delegation, fail closed (never the service identity).
    if artifact_ids:
        try:
            headers = _require_user_headers()
        except MissingDelegationError as exc:
            findings.append(f"cited-artifact fetch refused: {exc}")
        else:
            async with httpx.AsyncClient() as client:
                for aid in artifact_ids:
                    url = (
                        artifact_url(MANTLE_URI, aid)
                        if workspace_id
                        else artifact_url(MANTLE_URI, aid)
                    )
                    try:
                        resp = await client.get(url, headers=headers, timeout=30)
                    except Exception as exc:
                        findings.append(f"artifact {aid}: fetch failed ({type(exc).__name__})")
                        continue
                    if resp.status_code != 200:
                        findings.append(f"artifact {aid}: HTTP {resp.status_code}")
                        continue
                    art = resp.json()
                    ctx = art.get("context") or {}
                    if isinstance(ctx, str):
                        try:
                            ctx = json.loads(ctx)
                        except json.JSONDecodeError:
                            ctx = {}
                    item = {
                        "id": art.get("id") or aid,
                        "title": ctx.get("title") or art.get("title") or "",
                        "content": art.get("content") or "",
                    }
                    for field in _lineage.EDGE_FIELDS:
                        if art.get(field):
                            item[field] = art[field]
                    evidence.append(item)

    # (b) corpus grounding: op.retrieve (mantle FTS) under the caller's grants.
    #     The organon requires the caller's own token — with none, the corpus
    #     leg cannot run and that fact is reported, not papered over.
    if token:
        reach_fn = _RETRIEVE_REACH
        if reach_fn is None:
            # No reach wired by a host: op.retrieve is reached on sage through Crystal, as any
            # persona reaches another, under the caller's own credential (2026-10-18: this leg was
            # dark in every deployment, because no host ever set the reach). Not by loading sage's
            # module, a coupling §3.3 disallows.
            hits = await _retrieve_on_sage(input, findings)
        else:
            try:
                hits = reach_fn(input, token)
            except Exception as exc:  # the capability is fail-soft; belt and braces
                hits = []
                findings.append(f"op.retrieve raised {type(exc).__name__} (grounding skipped)")
            if hits is None:
                hits = []
        seen = {e["id"] for e in evidence}
        added = 0
        for h in hits:
            if h.get("id") in seen:
                continue
            evidence.append(h)
            added += 1
        if not hits:
            findings.append(
                "op.retrieve returned no evidence for this query (no live "
                "artifact matched, or mantle search is unavailable — the organon "
                "is fail-soft and does not distinguish the two)"
            )
        else:
            findings.append(f"op.retrieve grounded {added} corpus artifact(s)")
    else:
        findings.append(
            "op.retrieve skipped: no verified user delegation on this request — "
            "corpus search runs only under the caller's own grants"
        )

    # (d) respond: grounded answer with citations, or a computed refusal.
    parts: list[str] = []
    citations: list[str] = []
    if evidence:
        extract, cited = _grounded_extract(evidence)
        if extract:
            parts.append(
                "Grounded evidence from the corpus (extracts, cited by artifact id):\n\n"
                + extract
            )
            citations = cited

    by_id = {str(e.get("id")): e for e in evidence}
    result: dict[str, Any] = {
        "answer": "\n\n".join(parts) if parts else None,
        "citations": citations,
        "refusal": None,
        "findings": findings,
        # Each pair of cited artifacts, inside or outside the cone; the citation order stands.
        "pairs": _lineage.pair_labels([by_id[c] for c in citations if c in by_id]),
    }
    if not parts:
        # A computed refusal: every leg that ran came back empty, and every
        # leg that could not run is named above.
        result["refusal"] = {
            "reason": (
                "no grounded answer exists for this input: "
                f"{len(evidence)} evidence artifact(s)"
            ),
            "query": (input or "")[:500],
            "evidence_count": len(evidence),
            "findings": findings,
        }
    return json.dumps(result, indent=2)


# ---------------------------------------------------------------------------
# Workflow helpers
# ---------------------------------------------------------------------------

_CONDITION_OPS = {
    "eq":  lambda a, b: a == b,
    "ne":  lambda a, b: a != b,
    "gt":  lambda a, b: a is not None and b is not None and a > b,
    "gte": lambda a, b: a is not None and b is not None and a >= b,
    "lt":  lambda a, b: a is not None and b is not None and a < b,
    "lte": lambda a, b: a is not None and b is not None and a <= b,
}


def _evaluate_condition(condition: dict[str, Any], state_context: dict[str, Any]) -> bool:
    """Evaluate a workflow step condition against the State Artifact's context.

    Returns True if the step should execute, False if it should be skipped.
    Supported operators: eq, ne, gt, gte, lt, lte.
    """
    field = condition.get("field")
    if not field:
        return True  # no field specified = always execute

    value = state_context.get(field)

    for op_name, op_fn in _CONDITION_OPS.items():
        if op_name in condition:
            return op_fn(value, condition[op_name])

    # No recognised operator — default to execute
    return True


async def _get_artifact(client: httpx.AsyncClient, workspace_id: str, artifact_id: str) -> dict:
    """Fetch an artifact, trying the workspace first then collection batch lookup.

    LLM connection artifacts live in collections (not workspaces), so a
    workspace-only lookup would 404.  The fallback uses the global
    ``POST /artifacts/batch`` endpoint.
    """
    # Try workspace first (covers most artifacts)
    resp = await client.get(
        artifact_url(MANTLE_URI, artifact_id),
        headers=_require_user_headers(),
        timeout=30,
    )
    if resp.status_code == 200:
        return resp.json()

    # Fallback: search collections by root_id batch
    batch_resp = await client.post(
        # Was `/collections/artifacts/batch` with `root_ids`, and both were wrong. Mantle serves
        # `/artifacts/batch` — there is no `collections` plane — and the body field is
        # `artifact_ids`. The 404 fell into the `status_code == 200` guard below, so this
        # fallback silently found nothing and the caller saw only the workspace miss.
        f"{MANTLE_URI}/artifacts/batch",
        headers=_require_user_headers(),
        json={"artifact_ids": [artifact_id]},
        timeout=30,
    )
    if batch_resp.status_code == 200:
        body = batch_resp.json()
        # `/artifacts/batch` ANSWERS `{items, total, has_more}` (P-6/P-7, 2026-08-25), not a
        # bare list. This tested `isinstance(results, list)`, so even with the path corrected it
        # would have found nothing and said nothing — the same envelope miss that broke the
        # astra UI. The bare list is still read, so an older node keeps working.
        results = body.get("items", []) if isinstance(body, dict) else (body or [])
        if results:
            return results[0]

    # Neither path found it — raise the original workspace error
    resp.raise_for_status()
    return resp.json()


async def _patch_artifact_context(
    client: httpx.AsyncClient,
    workspace_id: str,
    artifact_id: str,
    context_updates: dict[str, Any],
) -> None:
    """PATCH a workspace artifact's context with the given updates (merged)."""
    # Fetch current context to merge
    artifact = await _get_artifact(client, workspace_id, artifact_id)
    current_ctx = artifact.get("context", {})
    if isinstance(current_ctx, str):
        try:
            current_ctx = json.loads(current_ctx)
        except json.JSONDecodeError:
            current_ctx = {}

    current_ctx.update(context_updates)

    await client.patch(
        artifact_url(MANTLE_URI, artifact_id),
        headers=_require_user_headers(),
        json={"context": current_ctx},
        timeout=30,
    )


async def _call_server_tool(client: httpx.AsyncClient, server: str, tool: str, arguments: dict,
                            *, headers: Optional[dict] = None, timeout: float = 120) -> Any:
    """Call `tool` on an MCP server through Crystal: a persona by name, or an MCP server artifact
    by id (`POST /personas/{server}/tools/call`), under the caller's delegation.

    2026-10-18: steps posted to `/artifacts/{server}/op/invoke` with a persona's name, which names
    no artifact, so every tool step and every `chain_tasks` step answered 404.
    """
    resp = await client.post(
        f"{CRYSTAL_URI.rstrip('/')}/personas/{quote(str(server).strip(), safe='')}/tools/call",
        headers=headers or await _caller_headers_to(server),
        json={"name": tool, "arguments": arguments or {}},
        timeout=timeout,
    )
    resp.raise_for_status()
    return resp.json()


async def _dispatch_child_transform(
    client: httpx.AsyncClient,
    workspace_id: str,
    transform_id: str,
    extra_params: dict[str, Any],
) -> dict:
    """Invoke a child Transform via POST /artifacts/{id}/op/invoke.

    This is the canonical artifact-invoke path. The operation_dispatcher
    reads the transform's type.json, enforces grants, and routes to the
    right handler (direct MCP tool for run.type=mcp-tool, or back to
    lumen:execute_transform for workflow/llm/transform-ref types).
    """
    body: dict[str, Any] = {
        "workspace_id": workspace_id,
        "params": extra_params or {},     # the transform type maps it to `execute_transform(params=)`
    }
    resp = await client.post(
        artifact_url(CRYSTAL_URI, transform_id, "op", "invoke"),
        headers=_require_caller_headers(),
        json=body,
        timeout=300,  # pipeline steps can be long-running
    )
    resp.raise_for_status()
    return resp.json()


# ---------------------------------------------------------------------------
# Tool: run_workflow
# ---------------------------------------------------------------------------

async def _workflow_links(client: httpx.AsyncClient, workflow_id: str) -> dict[str, str]:
    """{relationship: linked id} for the workflow's typed links the caller may read."""
    resp = await client.get(artifact_url(MANTLE_URI, workflow_id, "children"), headers=_require_user_headers(),
                            params={"links": "*", "limit": 1000})
    if resp.status_code != 200:
        return {}
    body = resp.json()
    out: dict[str, str] = {}
    for m in (body.get("items", body) if isinstance(body, dict) else body) or []:
        rel = m.get("relationship")
        if rel and rel not in out:
            out[rel] = m.get("root_id") or m.get("id")
    return out


async def _links_for(client: httpx.AsyncClient, workflow_id: str, given: Optional[dict]) -> dict[str, str]:
    """A workflow's links: as the person's session lists them when given (a persona's delegation
    cannot list a link whose item is sealed, so a timer's or a run's reach left it out, BUG-051),
    else as Lumen reads them. Each becomes part of the reach the person approves at Origin."""
    if isinstance(given, dict) and given:
        return {str(k): str(v) for k, v in given.items() if isinstance(k, str) and isinstance(v, str) and v}
    return await _workflow_links(client, workflow_id)


def _given_ctx(doc: dict, context: Optional[dict]) -> dict:
    """A card's context: the caller's own, as the person's session read it, when given; else as
    Mantle shows it to this persona. A persona's delegation opens no sealed field (John,
    2026-11-10, Q9), so the steps, `runs_to` and title of a person's workflow reach Lumen only
    this way (BUG-044). It is taken only for a card Mantle shows the person can read, and every
    step still runs on the person's own grants."""
    return dict(context) if isinstance(context, dict) and context else _ctx_of(doc)


async def _workflow_runs_to(client: httpx.AsyncClient, artifact_id: str, headers: dict) -> str:
    """The Runs collection of `artifact_id` when it is a workflow, made if it has none; "" for
    anything else (a single step, an operator, a card the caller cannot read)."""
    resp = await client.get(artifact_url(MANTLE_URI, artifact_id), headers=headers)
    if resp.status_code != 200:
        return ""
    doc = resp.json()
    ctx = _timers._context(doc)
    if (ctx.get("run") or {}).get("type") != "workflow":
        return ""
    runs_to = await _runs_container(client, artifact_id, ctx, "")
    return runs_to


async def _titles_of(client: httpx.AsyncClient, picked: dict, headers: dict, given: Optional[dict] = None) -> dict:
    """The titles a timer's view shows for its picks (`timer.titles`), read as the person scheduling
    it sees each artifact. `given` holds, by pick, a context the person's own session read: a sealed
    title reaches Lumen only this way (`_given_ctx`). An artifact it cannot read is left out, and the
    view shows its id."""
    out = {}
    given = given or {}
    for key, artifact_id in picked.items():
        try:
            resp = await client.get(artifact_url(MANTLE_URI, artifact_id), headers=headers)
        except httpx.HTTPError:
            continue
        if resp.status_code != 200:
            continue
        doc = resp.json()
        name = _given_ctx(doc, given.get(key)).get("title") or doc.get("name") or doc.get("title")
        if name:
            out[key] = str(name)
    return out


async def _runs_container(client: httpx.AsyncClient, workflow_id: str, ctx: dict, workspace_id: str,
                          save: bool = True) -> str:
    """Where a workflow's Run cards go: its own Runs collection (`context.runs_to`), made on its first
    run, so the workspace does not fill with runs. A caller that cannot make one (a timer's key,
    which creates nothing top-level) records into the workspace instead."""
    if ctx.get("runs_to"):
        return str(ctx["runs_to"])
    try:
        headers = _require_user_headers()
        made = await client.post(f"{MANTLE_URI}/artifacts", headers=headers, json={
            "content_type": "application/vnd.agience.collection+json",
            "name": f"Runs — {ctx.get('title') or 'workflow'}"})
        if made.status_code < 400:
            runs_to = made.json().get("id")
            ctx["runs_to"] = runs_to
            if save:
                await client.patch(artifact_url(MANTLE_URI, workflow_id), headers=headers,
                                   json={"context": json.dumps(ctx)})
            return runs_to
    except Exception:  # noqa: BLE001 — the run is recorded beside the workflow instead
        log.warning("could not make a Runs collection for %s", workflow_id, exc_info=True)
    return workspace_id


@mcp.tool(
    description=(
        "Execute a multi-step workflow defined by a Transform artifact. "
        "Reads steps from the artifact's run block, evaluates conditions "
        "against a State Artifact, dispatches each step via the platform, "
        "and handles bounded retry loops."
    )
)
async def run_workflow(
    workflow_artifact_id: str,
    workspace_id: Optional[str] = None,
    params: Optional[str] = None,
    context: Optional[dict] = None,
) -> str:
    """
    Args:
        workflow_artifact_id: ID of the workflow Transform artifact.
        workspace_id: Workspace containing the workflow and state artifacts.
        params: JSON string of additional parameters (must include state_artifact_id).
    """
    # Every failure return in this tool is a JSON object (`{"error": ...}`), matching the JSON
    # `execute_transform` returns on every other branch of its `run.type == "workflow"` delegation —
    # a caller doing `json.loads` gets a parseable result whether the workflow was refused or ran.
    if not workspace_id:
        return json.dumps({"error": "workspace_id is required for workflow execution."})

    extra: dict[str, Any] = {}
    if params:
        try:
            extra = json.loads(params)
        except json.JSONDecodeError:
            return json.dumps({"error": f"params is not valid JSON: {params[:200]}"})

    state_artifact_id = extra.get("state_artifact_id")

    async with httpx.AsyncClient() as client:
        # 1. Fetch the workflow Transform artifact
        try:
            workflow_artifact = await _get_artifact(client, workspace_id, workflow_artifact_id)
        except httpx.HTTPStatusError as exc:
            return json.dumps({"error": f"failed to fetch workflow artifact "
                                        f"{workflow_artifact_id}: {exc.response.status_code}"})
        except MissingDelegationError as exc:
            return json.dumps({"error": str(exc)})

        ctx = workflow_artifact.get("context", {})
        if isinstance(ctx, str):
            try:
                ctx = json.loads(ctx)
            except json.JSONDecodeError:
                return json.dumps({"error": "workflow artifact has invalid JSON context."})
        if isinstance(context, dict) and context and not _run_block(ctx):
            # The person's own reading of it, when Lumen cannot read its sealed steps (BUG-044); a
            # timer's delegation reads them itself, and a card's own steps are never replaced.
            ctx = dict(context)

        # Find the run block
        run = (
            ctx.get("run")
            or (ctx.get("transform") or {}).get("run")
            or (ctx.get("order") or {}).get("run")
        )
        if not run or run.get("type") != "workflow":
            return json.dumps({"error": f"artifact {workflow_artifact_id} is not a workflow "
                                        f"(run.type={run.get('type') if run else 'missing'})."})

        steps = run.get("steps") or []
        retry_config = run.get("retry")

        if not steps:
            return "Workflow has no steps."

        # 1b. The run's record: a Run card holding each step's status, output and error, which is
        # also the state a step's `condition` and a `retry` read. A caller naming its own state
        # artifact keeps it.
        run_id = ""
        run_record: Optional[dict] = None
        if not state_artifact_id:
            try:
                runs_to = await _runs_container(client, workflow_artifact_id, ctx, workspace_id)
                run_record = _runs.new_run(workflow_artifact_id, ctx.get("title") or "", steps)
                made = await client.post(f"{MANTLE_URI}/artifacts", headers=_require_user_headers(), json={
                    "container_id": runs_to, "content_type": _runs.RUN_TYPE,
                    "context": json.dumps(run_record)})
                if made.status_code < 400:
                    run_id = state_artifact_id = made.json().get("id")
                else:
                    run_record = None
            except Exception:  # noqa: BLE001 — a run with no record still runs
                run_record = None
                log.warning("could not record a run of %s", workflow_artifact_id, exc_info=True)

        async def _record() -> None:
            if run_record is None or not run_id:
                return
            try:
                await _patch_artifact_context(client, workspace_id, run_id, {
                    k: run_record[k] for k in ("status", "steps", "finished_at", "error") if k in run_record})
            except Exception as exc:  # noqa: BLE001
                log.warning("could not update run %s: %s", run_id, exc)

        # 2. Execute steps. Each step's output is in reach of the steps after it
        # (`$.previous`, `$.steps.<name>`; `runs.py`), and its artifacts are the workflow's links.
        links: dict[str, str] = {}
        if any(isinstance(v, str) and v.startswith(_runs.LINK)
               for st in steps for v in (st.get("arguments") or {}).values()):
            links = await _workflow_links(client, workflow_artifact_id)
        results: list[dict[str, Any]] = []
        retry_count = 0
        retries_performed = 0
        outputs: dict[str, Any] = {}
        previous: dict[str, Any] = {}

        async def _failed(index: int, error_msg: str) -> None:
            nonlocal run_record
            if run_record is not None:
                run_record = _runs.finish(_runs.mark(run_record, index, "failed", error=error_msg), "failed", error_msg)
                await _record()

        async def _execute_steps_from(start_index: int) -> str | None:
            """Execute steps starting from start_index. Returns error string or None."""
            nonlocal run_record
            for i in range(start_index, len(steps)):
                step = steps[i]
                step_name = step.get("name", f"step_{i}")
                operator_id = step.get("operator_id")
                child_transform_id = operator_id or step.get("transform_id")

                if not child_transform_id:
                    return json.dumps({"error": f"step {i} ({step_name}) names no operator."})

                # Evaluate condition if present
                condition = step.get("condition")
                if condition and state_artifact_id:
                    try:
                        state_art = await _get_artifact(client, workspace_id, state_artifact_id)
                        state_ctx = state_art.get("context", {})
                        if isinstance(state_ctx, str):
                            state_ctx = json.loads(state_ctx)
                    except Exception:
                        state_ctx = {}

                    if not _evaluate_condition(condition, state_ctx):
                        log.info("Workflow step %d (%s) skipped � condition not met", i, step_name)
                        results.append({"step": i, "name": step_name, "status": "skipped"})
                        continue

                # Update state artifact with current step info
                if state_artifact_id:
                    try:
                        await _patch_artifact_context(client, workspace_id, state_artifact_id, {
                            "status": "running",
                            "current_step": step_name,
                            "step_index": i,
                        })
                    except Exception as exc:
                        log.warning("Failed to update state artifact step info: %s", exc)

                if run_record is not None:
                    run_record = _runs.mark(run_record, i, "running")
                    await _record()

                # Build params for child dispatch: the run's parameters, what the steps before
                # returned, and this step's own mapping resolved against both.
                scope = {**extra, "steps": dict(outputs), **({"previous": previous["v"]} if "v" in previous else {})}
                if operator_id:
                    # An operator takes exactly the arguments the step gives it: its links, then
                    # what earlier steps returned.
                    try:
                        child_params = _runs.resolve_mapping(
                            _runs.resolve_links(step.get("arguments") or {}, links), scope)
                    except _runs.LinkMissing as exc:
                        error_msg = f"Step {i} ({step_name}) failed: {exc}"
                        results.append({"step": i, "name": step_name, "status": "error", "error": error_msg})
                        await _failed(i, error_msg)
                        return json.dumps({"error": error_msg, "step": i, "name": step_name, "run_id": run_id})
                else:
                    child_params = {**scope, **_runs.resolve_mapping(step.get("input_mapping") or {}, scope)}

                # Dispatch child transform
                log.info("Workflow step %d (%s) � dispatching transform %s", i, step_name, child_transform_id)
                try:
                    result = await _dispatch_child_transform(
                        client, workspace_id, child_transform_id, child_params,
                    )
                    failure = _timers.step_failure(result)
                    if failure:
                        # 2026-10-18: a step whose tool answered an error was recorded as completed,
                        # and the workflow reported success over it.
                        raise RuntimeError(failure)
                    results.append({"step": i, "name": step_name, "status": "completed", "result": result})
                    value = _runs.output_of(result)
                    outputs[step_name] = value
                    previous["v"] = value
                    if run_record is not None:
                        run_record = _runs.mark(run_record, i, "completed", output=value)
                        await _record()
                except httpx.HTTPStatusError as exc:
                    error_msg = f"Step {i} ({step_name}) failed: HTTP {exc.response.status_code}"
                    try:
                        error_msg += f" � {exc.response.text[:300]}"
                    except Exception:
                        pass
                    results.append({"step": i, "name": step_name, "status": "error", "error": error_msg})

                    # Update state with error
                    if state_artifact_id:
                        try:
                            await _patch_artifact_context(client, workspace_id, state_artifact_id, {
                                "status": "error",
                                "error": error_msg,
                            })
                        except Exception:
                            pass
                    await _failed(i, error_msg)
                    # The state artifact keeps the human-readable string; the tool return is JSON
                    # (see the note at the top of run_workflow) — this is the branch that fires on a
                    # real step failure, the one a caller most needs to be able to parse.
                    return json.dumps({"error": error_msg, "step": i, "name": step_name, "run_id": run_id})
                except Exception as exc:
                    error_msg = f"Step {i} ({step_name}) failed: {exc}"
                    results.append({"step": i, "name": step_name, "status": "error", "error": error_msg})
                    if state_artifact_id:
                        try:
                            await _patch_artifact_context(client, workspace_id, state_artifact_id, {
                                "status": "error",
                                "error": error_msg,
                            })
                        except Exception:
                            pass
                    await _failed(i, error_msg)
                    return json.dumps({"error": error_msg, "step": i, "name": step_name, "run_id": run_id})

            return None  # success

        # Initial execution from step 0
        error = await _execute_steps_from(0)
        if error:
            return error

        # 3. Retry logic
        if retry_config and state_artifact_id:
            on_field = retry_config.get("on_field")
            max_retries = retry_config.get("max_retries", 0)
            restart_from = retry_config.get("restart_from_step", 0)

            # Read initial retry_count from state (may have been set by a previous run)
            try:
                state_art = await _get_artifact(client, workspace_id, state_artifact_id)
                state_ctx = state_art.get("context", {})
                if isinstance(state_ctx, str):
                    state_ctx = json.loads(state_ctx)
                retry_count = state_ctx.get("retry_count", 0)
            except Exception:
                pass

            while retry_count < max_retries:
                # Re-fetch state to check retry condition
                try:
                    state_art = await _get_artifact(client, workspace_id, state_artifact_id)
                    state_ctx = state_art.get("context", {})
                    if isinstance(state_ctx, str):
                        state_ctx = json.loads(state_ctx)
                except Exception:
                    break

                should_retry = state_ctx.get(on_field)
                if not should_retry:
                    break

                retry_count += 1
                retries_performed += 1
                log.info("Workflow retry %d/%d � restarting from step %d", retry_count, max_retries, restart_from)

                # Update retry_count in state
                try:
                    await _patch_artifact_context(client, workspace_id, state_artifact_id, {
                        "retry_count": retry_count,
                    })
                except Exception as exc:
                    log.warning("Failed to update retry_count in state: %s", exc)

                error = await _execute_steps_from(restart_from)
                if error:
                    return error

        # 4. Mark completed
        if state_artifact_id:
            try:
                await _patch_artifact_context(client, workspace_id, state_artifact_id, {
                    "status": "completed",
                    "error": None,
                })
            except Exception as exc:
                log.warning("Failed to mark state as completed: %s", exc)

        if run_record is not None:
            run_record = _runs.finish(run_record, "completed")
            await _record()

        completed = sum(1 for r in results if r.get("status") == "completed")
        skipped = sum(1 for r in results if r.get("status") == "skipped")
        recorded = f" Run: {run_id}." if run_id else ""
        return f"Workflow completed: {completed} steps executed, {skipped} skipped, {retries_performed} retries.{recorded}"


# ---------------------------------------------------------------------------
# Tool: execute_transform — Transform artifact execution
# ---------------------------------------------------------------------------

_MAX_TRANSFORM_DEPTH = 10


def _resolve_input_mapping(mapping: dict[str, Any], params: dict[str, Any]) -> dict[str, Any]:
    """Resolve '$.path' references (`a.b[0].c`) in mapping against params (`runs.resolve_mapping`)."""
    return _runs.resolve_mapping(mapping, params)


@mcp.tool(
    description=(
        "Execute a Transform artifact. Reads the artifact's run block and dispatches "
        "based on run.type: 'mcp-tool' calls an MCP tool directly, 'transform-ref' "
        "delegates to another Transform artifact, 'workflow' runs the multi-step "
        "workflow engine."
    )
)
async def execute_transform(
    transform_id: str,
    workspace_id: Optional[str] = None,
    params: Optional[Any] = None,
    input: Optional[str] = None,
    artifacts: Optional[list[str]] = None,
    depth: int = 0,
    context: Optional[dict] = None,
) -> str:
    """
    Args:
        transform_id: ID of the Transform artifact to execute.
        workspace_id: Workspace the run belongs to; the artifact's own container when omitted.
        params: Additional parameters, as an object or a JSON string.
        input: A text input, available to input mappings as `input`.
        artifacts: Artifact ids, available to input mappings as `artifacts`.
        depth: Internal recursion depth guard — do not set manually.
    """
    if not transform_id:
        return json.dumps({"error": "transform_id is required"})

    if depth >= _MAX_TRANSFORM_DEPTH:
        return json.dumps({"error": f"Transform recursion depth exceeded (max {_MAX_TRANSFORM_DEPTH})"})

    invoke_params: dict[str, Any] = {}
    if isinstance(params, dict):
        invoke_params = dict(params)
    elif params:
        try:
            invoke_params = json.loads(params)
        except (TypeError, json.JSONDecodeError):
            return json.dumps({"error": f"params is not an object or valid JSON: {str(params)[:200]}"})
    if input is not None:
        invoke_params["input"] = input
    if artifacts is not None:
        invoke_params["artifacts"] = artifacts

    # Fetch the transform artifact
    async with httpx.AsyncClient() as client:
        try:
            transform_artifact = await _get_artifact(client, workspace_id or "", transform_id)
        except httpx.HTTPStatusError as exc:
            return json.dumps({"error": f"Transform artifact not found: {transform_id} (HTTP {exc.response.status_code})"})
        except MissingDelegationError as exc:
            return json.dumps({"error": str(exc)})
    # A transform invoked on its card runs in the container that holds it.
    workspace_id = workspace_id or transform_artifact.get("collection_id") or ""
    if not workspace_id:
        return json.dumps({"error": "workspace_id is required: the transform is in no container"})
    invoke_params["workspace_id"] = workspace_id
    invoke_params["transform_id"] = transform_id

    # Parse context
    raw_ctx = transform_artifact.get("context", {})
    if isinstance(raw_ctx, str):
        try:
            raw_ctx = json.loads(raw_ctx)
        except json.JSONDecodeError:
            pass
    if isinstance(context, dict) and context and not _run_block(raw_ctx if isinstance(raw_ctx, dict) else {}):
        # The person's own reading of it, when Lumen cannot read its sealed steps (BUG-044).
        raw_ctx = dict(context)
    if isinstance(raw_ctx, str):
        try:
            raw_ctx = json.loads(raw_ctx)
        except json.JSONDecodeError:
            return json.dumps({"error": "Transform artifact has invalid JSON context"})
    ctx = raw_ctx if isinstance(raw_ctx, dict) else {}

    # Inject artifact metadata so input_mapping can reference them
    invoke_params["_artifact_id"] = transform_id
    invoke_params["_artifact_content"] = transform_artifact.get("content")

    run = (
        ctx.get("run")
        or (ctx.get("transform") or {}).get("run")
        or (ctx.get("order") or {}).get("run")
    )
    if not run:
        return json.dumps({"error": "Transform artifact has no 'run' block"})

    run_type = run.get("type")

    # --- mcp-tool: call an MCP tool on a named server ---
    if run_type == "mcp-tool":
        # A persona by name ("astra") or an MCP server artifact by id; Crystal resolves either.
        server = run.get("server")
        if not server:
            return json.dumps({"error": "Transform run block is missing 'server'"})

        tool = run.get("tool")
        if not tool:
            return json.dumps({"error": "Transform run block is missing 'tool'"})

        input_mapping = run.get("input_mapping") or {}
        tool_args = _resolve_input_mapping(input_mapping, invoke_params)

        async with httpx.AsyncClient() as client:
            try:
                result = await _call_server_tool(client, server, tool, tool_args)
                return json.dumps(result, indent=2)
            except httpx.HTTPStatusError as exc:
                return json.dumps({"error": f"Tool execution failed: HTTP {exc.response.status_code} — {exc.response.text[:300]}"})
    # --- transform-ref: delegate to another Transform artifact ---
    elif run_type in {"transform-ref", "order-ref"}:
        child_transform_id = run.get("transform_id")
        if not child_transform_id:
            return json.dumps({"error": "transform-ref run block is missing 'transform_id'"})

        child_params = dict(invoke_params)
        input_mapping = run.get("input_mapping") or {}
        mapped = _resolve_input_mapping(input_mapping, invoke_params)
        child_params.update(mapped)
        child_params["transform_id"] = child_transform_id

        return await execute_transform(
            workspace_id=workspace_id,
            transform_id=child_transform_id,
            params=json.dumps({k: v for k, v in child_params.items() if not k.startswith("_")}),
            depth=depth + 1,
        )

    # --- workflow: delegate to run_workflow ---
    elif run_type == "workflow":
        workflow_params = {k: v for k, v in invoke_params.items()
                          if k not in ("transform_id", "_artifact_id", "_artifact_content")
                          and not k.startswith("_")}
        return await run_workflow(
            workflow_artifact_id=transform_id,
            workspace_id=workspace_id,
            params=json.dumps(workflow_params) if workflow_params else None,
            context=context,
        )

    # --- llm: a transform step runs inside the answer path, which stays grounded ---
    elif run_type == "llm":
        # Transforms with run.type == "llm" fail loudly rather than silently
        # skipping the step.
        raise NotImplementedError(
            "Transform run type 'llm': model dispatch removed 2026-07-22. A "
            "transform step executes inside Lumen's answer path, and that path is "
            "grounded operators over the artifact graph. Reach a model deliberately "
            "through its own tekton, where the call is explicit and the provenance "
            "records that a caller chose it."
        )

    elif run_type == "webhook":
        raise NotImplementedError("Transform run type 'webhook' is a declared placeholder; the spec is open.")

    else:
        return json.dumps({"error": f"Unknown Transform run type: {run_type!r}"})


# ---------------------------------------------------------------------------
# Tool: chain_tasks
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Chain multiple MCP tool calls sequentially via the platform's artifact-invoke "
        "path. Each step is {server, tool, arguments}; the literal string \"$prev\" in "
        "an argument value is replaced by the previous step's result. Runs under the "
        "caller's delegation (fails closed without one). Returns all step results and "
        "the final output; aborts on the first failed step."
    )
)
async def chain_tasks(
    steps: str,
    workspace_id: Optional[str] = None,
) -> str:
    """
    Args:
        steps: JSON array of step definitions, each with 'server', 'tool', 'arguments'.
        workspace_id: Workspace context for the chain.
    """
    try:
        step_list = json.loads(steps)
    except json.JSONDecodeError:
        return json.dumps({"error": f"steps is not valid JSON: {steps[:200]}"})
    if not isinstance(step_list, list) or not step_list:
        return json.dumps({"error": "steps must be a non-empty JSON array"})

    # The chain dispatches to caller-chosen servers/tools — the caller's own
    # credential only, never the persona's platform identity or its delegation.
    try:
        headers = _require_caller_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})

    results: list[dict[str, Any]] = []
    prev: Any = None
    async with httpx.AsyncClient() as client:
        for i, step in enumerate(step_list):
            if not isinstance(step, dict) or not step.get("server") or not step.get("tool"):
                return json.dumps({
                    "error": f"step {i} must be an object with 'server' and 'tool'",
                    "results": results,
                })
            args = dict(step.get("arguments") or {})
            # Feed the previous step's output forward: "$prev" placeholders.
            for k, v in args.items():
                if v == "$prev":
                    args[k] = prev
            try:
                prev = await _call_server_tool(client, step["server"], step["tool"], args,
                                               headers=headers)
            except httpx.HTTPStatusError as exc:
                results.append({
                    "step": i, "server": step["server"], "tool": step["tool"],
                    "status": "error",
                    "error": f"HTTP {exc.response.status_code} — {exc.response.text[:300]}",
                })
                return json.dumps({
                    "error": f"chain aborted at step {i} ({step['server']}:{step['tool']})",
                    "results": results,
                }, indent=2)
            except Exception as exc:
                results.append({
                    "step": i, "server": step["server"], "tool": step["tool"],
                    "status": "error", "error": f"{type(exc).__name__}: {exc}",
                })
                return json.dumps({
                    "error": f"chain aborted at step {i} ({step['server']}:{step['tool']})",
                    "results": results,
                }, indent=2)
            results.append({
                "step": i, "server": step["server"], "tool": step["tool"],
                "status": "completed", "result": prev,
            })
    return json.dumps({
        "steps_executed": len(results),
        "results": results,
        "final": prev,
    }, indent=2)


# ---------------------------------------------------------------------------
# Timers: schedule_action, arm_timer, disarm_timer, and the loop that fires them (`timers.py`)
# ---------------------------------------------------------------------------

def _timer_store() -> Optional["_timers.Store"]:
    """The node's armed-timer store, or None when this node keeps no timers (`LUMEN_TIMERS_DIR`)."""
    directory = os.getenv("LUMEN_TIMERS_DIR", "").strip()
    return _timers.Store(pathlib.Path(directory)) if directory else None


@mcp.tool(
    description=(
        "Create a timer artifact that will run an artifact's operation on a schedule: `every_minutes`, "
        "`daily_at` (HH:MM UTC) or `at` (an ISO time, once); or, in place of a schedule, on each change "
        "inside a container (`on_changes_in`, with `on_events` among artifact.created, artifact.updated "
        "and artifact.deleted; created when none are named), the run's body then carrying "
        "`params.artifact_id` and `params.event`. The target is usually a Transform "
        "(a workflow) or an Operator. The timer runs only once its owner arms it from the card, "
        "approving at Origin a job grant over what it reaches."
    )
)
async def schedule_action(
    workspace_id: str,
    target_artifact_id: str,
    every_minutes: Optional[int] = None,
    daily_at: Optional[str] = None,
    at: Optional[str] = None,
    operation: str = "invoke",
    body: Optional[dict] = None,
    title: Optional[str] = None,
    results_to: Optional[str] = None,
    inbox_to: Optional[str] = None,
    on_changes_in: Optional[str] = None,
    on_events: Optional[list] = None,
    context: Optional[dict] = None,
) -> str:
    """
    Args:
        workspace_id: Workspace for the timer artifact.
        target_artifact_id: The artifact whose operation runs.
        every_minutes / daily_at / at: The schedule; exactly one, or none with `on_changes_in`.
        on_changes_in: A container whose changes fire the timer, in place of a schedule.
        on_events: The changes there that fire it (default `artifact.created`).
        operation: The target's operation (default `invoke`).
        body: The operation's request body.
        title: The card's title.
        results_to: A container each run is recorded into.
        inbox_to: A container (usually the owner's Inbox) a failed run is raised into as an item.
        context: The target's context as the person's session read it; its title names the target.
    """
    schedule = {k: v for k, v in (("every_minutes", every_minutes), ("daily_at", daily_at), ("at", at))
                if v not in (None, "")}
    on = {"container_id": on_changes_in, "event_names": on_events} if on_changes_in else None
    try:
        kind, when = _timers.check_when({"schedule": schedule, "on": on})
    except _timers.ScheduleError as exc:
        return json.dumps({"error": str(exc)})
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=30) as client:
        # A workflow records its runs in its own Runs collection. Made here, while a person is
        # scheduling it: the timer's key creates nothing top-level, so its first run could not.
        # The timer records there too, unless told otherwise, so its key reaches it.
        if not results_to:
            results_to = await _workflow_runs_to(client, target_artifact_id, headers) or None
        picked = {"target": target_artifact_id, "results_to": results_to, "inbox_to": inbox_to}
        titles = await _titles_of(client, {k: v for k, v in picked.items() if v}, headers, {"target": context})
        timer_ctx = {
            "title": title or "Timer",
            "content_type": _timers.TIMER_TYPE,
            "timer": {kind: when,
                      "target": {"artifact_id": target_artifact_id, "operation": operation, "body": body or {}},
                      **({"results_to": results_to} if results_to else {}),
                      **({"inbox_to": inbox_to} if inbox_to else {}),
                      **({"titles": titles} if titles else {})},
        }
        resp = await client.post(f"{MANTLE_URI}/artifacts", headers=headers, json={
            "container_id": workspace_id, "content_type": _timers.TIMER_TYPE,
            "context": json.dumps(timer_ctx)})
    if resp.status_code >= 400:
        return json.dumps({"error": f"could not create the timer ({resp.status_code})"})
    doc = resp.json()
    return json.dumps({"timer_id": doc.get("id"), "armed": False,
                       "next": "open the timer artifact and arm it; it runs on the job grant you approve "
                               "at Origin"})


#: A timer's job at Origin: `lumen.timer.<timer id>` (`origin.services.authority_ledger`).
TIMER_JOB_PREFIX = "lumen.timer."


def _claims_of(token: str) -> dict:
    """A JWT's claims, unverified: read only to check what Origin minted for this very call."""
    import base64
    try:
        seg = token.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(seg + "=" * (-len(seg) % 4)))
    except Exception:                                             # noqa: BLE001
        return {}


def _timer_tokens(timer_id: str, entry: dict) -> tuple:
    """A firing's two delegations, from Origin under the timer's job grant, asked on Lumen's own
    key: `(200, Lumen's server delegation, the one narrowed to Crystal)`, or `(status, None, None)`
    with the status Origin refused with. Neither is kept past the firing."""
    job = f"{TIMER_JOB_PREFIX}{timer_id}"
    principal = str(entry.get("principal") or "")
    try:
        with httpx.Client(timeout=15) as client:
            def mint(audience: str):
                r = client.post(f"{ORIGIN_URI}/internal/job-delegation",
                                headers={"Authorization": f"Bearer {_auth.sign_exchange_jwt()}"},
                                json={"principal": principal, "job": job, "audience": audience,
                                      "job_grant": str(entry.get("job_grant") or "")})
                ok = r.status_code == 200
                return r.status_code, (str(r.json().get("access_token") or "") if ok else "")

            status, mine = mint("lumen")
            if status != 200 or not mine:
                return status, None, None
            status, run = mint("crystal")
            if status != 200 or not run:
                return status, None, None
            # Lumen's own server delegation, from the one narrowed to it: what Mantle takes from
            # Lumen. It keeps the grant's reach.
            r = client.post(f"{ORIGIN_URI}/internal/delegation-token",
                            headers={"Authorization": f"Bearer {_auth.sign_exchange_jwt()}"},
                            json={"server_client_id": LUMEN_CLIENT_ID, "subject_token": mine})
            if r.status_code != 200:
                return r.status_code, None, None
            return 200, str(r.json().get("token") or "") or None, run
    except httpx.HTTPError as exc:
        log.warning("timer %s: Origin could not be reached (%s)", timer_id, type(exc).__name__)
        return 599, None, None


@mcp.tool(
    description=(
        "Arm a Timer: fire it on its schedule, or on the changes it names, under the job grant its owner approved at Origin "
        "(`job_grant`, job `lumen.timer.<timer id>`). Called by the app's host once Origin's page "
        "returns the grant; the caller must be able to read the timer, and Origin must mint under "
        "the grant now."
    )
)
async def arm_timer(timer_id: str, job_grant: str) -> str:
    import asyncio as _asyncio

    store = _timer_store()
    if store is None:
        return json.dumps({"error": "this node keeps no timers (LUMEN_TIMERS_DIR is not set)"})
    try:
        headers = _require_user_headers()
        person = _get_delegation_user_id()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=20) as client:
        mine = await client.get(artifact_url(MANTLE_URI, timer_id), headers=headers)
    if mine.status_code != 200 or mine.json().get("content_type") != _timers.TIMER_TYPE:
        return json.dumps({"error": "no such timer, or you cannot read it"})
    entry = {"job_grant": job_grant, "principal": person}
    # Origin proves the grant: a firing's delegations are minted under it now, reaching the timer.
    status, key, run = await _asyncio.to_thread(_timer_tokens, timer_id, entry)
    if status != 200 or not key or not run:
        return json.dumps({"error": f"Origin minted nothing under that job grant ({status}); "
                                    f"approve it at Origin again"})
    claims = _claims_of(run)
    if claims.get("job_grant") != job_grant or timer_id not in (claims.get("job_reach") or []):
        return json.dumps({"error": "the approved job grant does not reach this timer"})
    # The timer's settings are sealed under its owner's key, which only the grant's own delegation
    # opens, and only for what the grant lists (John, 2026-11-10): read them on it.
    async with httpx.AsyncClient(timeout=20) as client:
        granted = await client.get(artifact_url(MANTLE_URI, timer_id),
                                   headers={"Authorization": f"Bearer {key}"})
    if granted.status_code != 200:
        return json.dumps({"error": f"Lumen could not read the timer under its job grant "
                                    f"({granted.status_code})"})
    ctx = _timers._context(granted.json())
    try:
        kind, when = _timers.check_when(ctx.get("timer"))
    except _timers.ScheduleError as exc:
        return json.dumps({"error": f"the timer's schedule: {exc}"})
    store.arm(timer_id, job_grant, person, last_run=(ctx.get("timer_state") or {}).get("last_run"),
              **{kind: when})
    log.info("timer armed: %s (job grant %s)", timer_id, job_grant)
    return json.dumps({"timer_id": timer_id, "armed": True, "job_grant": job_grant})


@mcp.tool(
    description=(
        "What a Timer's job grant must reach to run what it runs: the timer and its target, where it "
        "records runs and raises failures, the container whose changes fire it, and for a workflow each operator a step invokes and each "
        "artifact a step links; never its workspace. The person arming it approves this list at Origin. "
        "Answers `need` (ids) when it must read sealed items first: call again with `contexts`, each "
        "id's context as read in the person's own session."
    )
)
async def timer_reach(timer_id: str, contexts: Optional[dict] = None,
                      links: Optional[dict] = None) -> str:
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    # Before a timer is armed nothing opens its owner's key for Lumen (John, 2026-11-10: only a
    # live job grant does), so its settings and its target's steps reach Lumen without their
    # sealed fields. Lumen names what it needs (`need`); the app reads those in the person's own
    # session and asks again with their contexts. A context is taken only for an item Mantle shows
    # the person can read, and what it yields is the list the person approves at Origin.
    given = {str(k): v for k, v in (contexts or {}).items() if isinstance(v, dict)}
    given_links = links

    def context_of(doc_id: str, doc: dict) -> dict:
        return given[doc_id] if doc_id in given else _timers._context(doc)

    async with httpx.AsyncClient(timeout=20) as client:
        mine = await client.get(artifact_url(MANTLE_URI, timer_id), headers=headers)
        if mine.status_code != 200 or mine.json().get("content_type") != _timers.TIMER_TYPE:
            return json.dumps({"error": "no such timer, or you cannot read it"})
        spec = context_of(timer_id, mine.json()).get("timer") or {}
        target = (spec.get("target") or {}).get("artifact_id")
        if not (spec.get("schedule") or spec.get("on")) or not target:
            if timer_id not in given:
                return json.dumps({"need": [timer_id]})
            return json.dumps({"error": "the timer has no schedule or no target to run"})
        workflow, links, tools = None, {}, []
        # Mantle opens a key by the artifact's root id, so the grant names that too.
        roots = [str(mine.json().get("root_id") or "")]
        got = await client.get(artifact_url(MANTLE_URI, target), headers=headers)
        if got.status_code == 200:
            roots.append(str(got.json().get("root_id") or ""))
            if "run" not in _timers._context(got.json()) and target not in given:
                return json.dumps({"need": [target]})
            workflow = context_of(target, got.json())
            run = _run_block(workflow)
            # Nothing to run is said now, before anything is approved at Origin (BUG-043,
            # 2026-11-10: a timer armed on an empty workflow failed every run).
            # A workflow with no steps has nothing to run either (BUG-043, reopened 2026-11-10: the
            # editor's "No steps yet" workflow holds a run block with an empty step list).
            empty = not run or (run.get("type") == "workflow" and not run.get("steps"))
            if empty and got.json().get("content_type") in _RUNNABLE_TYPES:
                return json.dumps({"error": "the timer's target has nothing to run: give it a step "
                                            "(a run block) before arming the timer"})
            if run.get("type") == "workflow":
                links = await _links_for(client, target, given_links)
                # A step made before steps were operators names a Transform calling a tool.
                need = []
                for step in run.get("steps") or []:
                    if step.get("transform_id") and not step.get("operator_id"):
                        sid = str(step["transform_id"])
                        got = await client.get(artifact_url(MANTLE_URI, sid), headers=headers)
                        if got.status_code != 200:
                            continue
                        if "run" not in _timers._context(got.json()) and sid not in given:
                            need.append(sid)
                            continue
                        tools += _raw_tool(context_of(sid, got.json()))
                if need:
                    return json.dumps({"need": need})
            tools += _raw_tool(workflow)
        platform = {}
        if tools:
            offered = await client.get(f"{MANTLE_URI}/artifacts/platform-operators", headers=headers)
            if offered.status_code == 200:
                platform = {(i.get("server"), i.get("tool")): i.get("id")
                            for i in (offered.json() or {}).get("items") or []}
    resources = _timers.reach(timer_id, spec, workflow, links, tools, platform)
    resources += [r for r in dict.fromkeys(roots) if r and r not in resources]
    return json.dumps({"resources": resources})


#: The targets Lumen runs from a run block: one with none fails every firing.
_RUNNABLE_TYPES = frozenset({"application/vnd.agience.transform+json",
                             "application/vnd.agience.workflow+json"})


def _run_block(ctx: dict) -> dict:
    """A card's run block, where the transform runner looks for it."""
    ctx = ctx or {}
    run = ctx.get("run") or (ctx.get("transform") or {}).get("run") or (ctx.get("order") or {}).get("run")
    return run if isinstance(run, dict) else {}


@mcp.tool(
    description=(
        "What one run of a workflow must reach, now: the workflow, its Runs collection, each operator "
        "a step invokes and each item a step links. The person approves this list at Origin for that "
        "one run. `context` and `links` are the workflow as the person's own session reads it."
    )
)
async def workflow_reach(workflow_id: str, context: Optional[dict] = None,
                         links: Optional[dict] = None) -> str:
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=20) as client:
        card = await client.get(artifact_url(MANTLE_URI, workflow_id), headers=headers)
        if card.status_code != 200:
            return json.dumps({"error": "no such workflow, or you cannot read it"})
        ctx = _given_ctx(card.json(), context)
        run = _run_block(ctx)
        steps = run.get("steps") or []
        if run.get("type") != "workflow" or not steps:
            return json.dumps({"error": "this workflow has no steps to run"})
        found = await _links_for(client, workflow_id, links)
        # The run records itself in the workflow's Runs collection, so the grant reaches it. Crystal
        # finds it as `context.runs_to`, else the workflow's `runs` link; one is made here, in the
        # person's session, when the workflow has neither, since the run's key makes nothing top-level.
        runs_to = found.get("runs") if not ctx.get("runs_to") else ""
        runs_to = runs_to or await _runs_container(client, workflow_id, ctx, "")
    out: list = []
    for rid in [workflow_id, str(card.json().get("root_id") or ""), str(runs_to or ""),
                *(str(st.get("operator_id") or "") for st in steps)]:
        if rid and rid not in out:
            out.append(rid)
    for st in steps:
        for value in (st.get("arguments") or {}).values():
            if isinstance(value, str) and value.startswith(_runs.LINK):
                target = found.get(value[len(_runs.LINK):])
                if target and target not in out:
                    out.append(target)
    return json.dumps({"resources": out})


@mcp.tool(
    description=(
        "Run a workflow once, now, on the one-shot job grant its owner approved at Origin for this run "
        "(`job` `lumen.run.<workflow>.<nonce>`): through the gateway, each step on its own persona, "
        "within that grant's reach."
    )
)
async def run_workflow_now(workflow_id: str, job: str, job_grant: str,
                           context: Optional[dict] = None) -> str:
    import asyncio as _asyncio

    try:
        _require_user_headers()
        person = _get_delegation_user_id()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    # Exactly `lumen.run.<this workflow>.<nonce>`: a prefix would let a grant for workflow `a.b`
    # pass for workflow `a` (review, 2026-11-10).
    import re as _re
    if not _re.fullmatch(_re.escape(f"lumen.run.{workflow_id}.") + r"[0-9a-f]{6,32}", job or ""):
        return json.dumps({"error": "that job is not a run of this workflow"})

    def mint() -> tuple:
        try:
            with httpx.Client(timeout=15) as client:
                r = client.post(f"{ORIGIN_URI}/internal/job-delegation",
                                headers={"Authorization": f"Bearer {_auth.sign_exchange_jwt()}"},
                                json={"principal": person, "job": job, "audience": "crystal",
                                      "job_grant": job_grant})
                return r.status_code, (str(r.json().get("access_token") or "") if r.status_code == 200 else "")
        except httpx.HTTPError:
            return 599, ""

    status, run_key = await _asyncio.to_thread(mint)
    if status != 200 or not run_key:
        return json.dumps({"error": f"Origin minted nothing under that run's grant ({status}); run it again"})
    claims = _claims_of(run_key)
    if claims.get("job_grant") != job_grant or workflow_id not in (claims.get("job_reach") or []):
        return json.dumps({"error": "the approved grant does not reach this workflow"})
    async with httpx.AsyncClient(timeout=300) as client:
        r = await client.post(artifact_url(CRYSTAL_URI, workflow_id, "op", "invoke"),
                              headers={"Authorization": f"Bearer {run_key}"},
                              json={"context": context or {}})
    try:
        return json.dumps(r.json()) if r.status_code < 400 else json.dumps(
            {"error": f"the run failed ({r.status_code}): {r.text[:300]}"})
    except ValueError:
        return json.dumps({"error": f"the run answered {r.status_code}"})


def _raw_tool(ctx: dict) -> list:
    """[(server, tool)] a card calls directly (`run.type: mcp-tool`), or []."""
    run = (ctx or {}).get("run") or {}
    if run.get("type") == "mcp-tool" and run.get("server") and run.get("tool"):
        return [(str(run["server"]), str(run["tool"]))]
    return []


@mcp.tool(description="Disarm a Timer: it does not fire again here, and the job grant it ran on is "
                       "named so the owner can revoke it at Origin. The caller must be able to read it.")
async def disarm_timer(timer_id: str) -> str:
    store = _timer_store()
    if store is None:
        return json.dumps({"error": "this node keeps no timers (LUMEN_TIMERS_DIR is not set)"})
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=20) as client:
        mine = await client.get(artifact_url(MANTLE_URI, timer_id), headers=headers)
    if mine.status_code != 200:
        return json.dumps({"error": "no such timer, or you cannot read it"})
    gone = store.disarm(timer_id)
    return json.dumps({"timer_id": timer_id, "disarmed": gone is not None,
                       "job_grant": (gone or {}).get("job_grant")})


# ---------------------------------------------------------------------------
# Inbox items: what needs a person
# ---------------------------------------------------------------------------

def _who() -> str:
    """Who is acting, for an item's history: the person's id, or "key" for a grant key."""
    try:
        return _get_delegation_user_id() or "key"
    except Exception:
        return "key"


async def _read_item(client: httpx.AsyncClient, item_id: str, headers: dict) -> tuple[Optional[dict], str]:
    resp = await client.get(artifact_url(MANTLE_URI, item_id), headers=headers)
    if resp.status_code != 200:
        return None, "no such item, or you cannot read it"
    doc = resp.json()
    if doc.get("content_type") != _inbox.ITEM_TYPE:
        return None, "this card is not an inbox item"
    return doc, ""


@mcp.tool(
    description=(
        "Raise an Inbox item: something that needs a person — an outlier, a failed routine, a draft "
        "to approve. It is placed in `container_id` (usually the person's Inbox) on the caller's own "
        "credential, with why it needs them, the artifacts it came from, and optionally an action "
        "(`artifact_id`, `operation`, `body`) that approving it runs."
    )
)
async def raise_item(container_id: str, title: str, reason: str,
                     evidence: Optional[list[str]] = None, action: Optional[dict] = None,
                     source_id: Optional[str] = None) -> str:
    try:
        context = _inbox.new_context(title, reason, evidence, action,
                                     {"artifact_id": source_id, "kind": "raised"} if source_id else None,
                                     by=_who())
        headers = _require_user_headers()
    except (_inbox.ItemError, MissingDelegationError) as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.post(f"{MANTLE_URI}/artifacts", headers=headers, json={
            "container_id": container_id, "content_type": _inbox.ITEM_TYPE,
            "context": json.dumps(context)})
    if resp.status_code >= 400:
        return json.dumps({"error": f"could not place the item there ({resp.status_code})"})
    return json.dumps({"item_id": resp.json().get("id"), "state": "new"})


@mcp.tool(
    description=(
        "Move an Inbox item: `triaged` (seen, being handled), `resolved` (done), or `new` (reopened). "
        "The move is recorded in the item's history with who made it and an optional note."
    )
)
async def set_item_state(item_id: str, state: str, note: str = "") -> str:
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=30) as client:
        doc, why = await _read_item(client, item_id, headers)
        if doc is None:
            return json.dumps({"error": why})
        try:
            ctx = _inbox.move(_timers._context(doc), state, by=_who(), note=note)
        except _inbox.ItemError as exc:
            return json.dumps({"error": str(exc)})
        resp = await client.patch(artifact_url(MANTLE_URI, item_id), headers=headers,
                                  json={"context": json.dumps(ctx)})
    if resp.status_code >= 400:
        return json.dumps({"error": f"could not record the move ({resp.status_code})"})
    return json.dumps({"item_id": item_id, "state": state})


@mcp.tool(
    description=(
        "Approve an Inbox item: run the action it carries on the approver's own credential, record "
        "what it returned on the item, and resolve it. An action that fails is recorded and the item "
        "stays open."
    )
)
async def approve_item(item_id: str, note: str = "") -> str:
    try:
        headers = _require_user_headers()
        caller = _require_caller_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=300) as client:
        doc, why = await _read_item(client, item_id, headers)
        if doc is None:
            return json.dumps({"error": why})
        ctx = _timers._context(doc)
        try:
            item = _inbox.item_of(ctx)
        except _inbox.ItemError as exc:
            return json.dumps({"error": str(exc)})
        action = item.get("action")
        if not action:
            return json.dumps({"error": "this item carries no action to approve; resolve it instead"})
        if item["state"] == "resolved":
            return json.dumps({"error": "this item is already resolved"})
        run = await client.post(
            artifact_url(CRYSTAL_URI, action["artifact_id"], "op", action.get("operation") or "invoke"),
            headers=caller, json=action.get("body") or {})
        try:
            result = run.json()
        except ValueError:
            result = {"text": run.text[:500]}
        failure = (_timers.step_failure(result) if 200 <= run.status_code < 300
                   else json.dumps(result)[:500])
        outcome = _inbox.outcome_of(run.status_code, result, failure)
        if failure is None:
            ctx = _inbox.move(ctx, "resolved", by=_who(), note=note or "approved", outcome=outcome)
        else:
            ctx = {**ctx, "item": {**item, "outcome": outcome}}
        await client.patch(artifact_url(MANTLE_URI, item_id), headers=headers,
                           json={"context": json.dumps(ctx)})
    if failure is not None:
        return json.dumps({"error": f"the action failed: {failure}", "item_id": item_id})
    return json.dumps({"item_id": item_id, "state": "resolved", "status": run.status_code})


# ---------------------------------------------------------------------------
# LLM connection: invoking the card calls the model it names
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Invoke an LLM connection card: send a conversation (`messages`, [{role, content}]) or one "
        "`input` to the model the card names, with the key it points at, and return the reply. The "
        "caller must be able to read the card and its key."
    )
)
async def invoke_connection(connection_id: str, messages: Any = None, input: Optional[str] = None,
                            max_tokens: Optional[int] = None) -> str:
    import asyncio as _asyncio
    from agience_chorus import _egress
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            resp = await client.get(artifact_url(MANTLE_URI, connection_id), headers=headers)
            if resp.status_code != 200:
                return json.dumps({"error": "no such connection, or you cannot read it"})
            card = _connection.read_card(resp.json())
            system, turns = _connection.messages_of(messages, input)
            key = await _use_secret(client, MANTLE_URI, card["secret_id"], connection_id, headers,
                                    "lumen", endpoint=_connection.PROVIDERS[card["provider"]])
        req = _connection.build(card, key, system, turns, max_tokens)
    except (_connection.ConnectionError_, _SecretUnavailable) as exc:
        return json.dumps({"error": str(exc)})
    try:
        answer = await _asyncio.to_thread(_egress.post, req.url, req.body, headers=req.headers, timeout=30)
    except _egress.EgressError as exc:
        return json.dumps({"error": f"{card['provider']} could not be reached: {exc}"})
    out = _connection.read_answer(card["provider"], answer.status, answer.text())
    log.info("connection %s invoked: %s %s (%s)", connection_id, card["provider"], card["model"],
             "error" if "error" in out else "ok")
    return json.dumps({**out, "connection_id": connection_id, "provider": card["provider"]})


# ---------------------------------------------------------------------------
# Reconciliation: several accounts of one event, compared fact by fact
# ---------------------------------------------------------------------------

def _ctx_of(doc: dict) -> dict:
    return _timers._context(doc)


@mcp.tool(
    description=(
        "Reconcile several accounts of one event: read every account in `collection_id` (each "
        "stating facts as `Label: value` lines), and write a reconciliation — what all agree on, "
        "where they differ (each version with its accounts and their evidence), and what only one "
        "states. No account is changed. With `inbox_to`, each difference is raised there as an Inbox "
        "item for a person to settle."
    )
)
async def reconcile(collection_id: str, inbox_to: str = "", out_to: str = "") -> str:
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=60) as client:
        coll = await client.get(artifact_url(MANTLE_URI, collection_id), headers=headers)
        if coll.status_code != 200:
            return json.dumps({"error": "no such collection, or you cannot read it"})
        page = await client.get(artifact_url(MANTLE_URI, collection_id, "children"), headers=headers,
                                params={"limit": 500})
        page.raise_for_status()
        body = page.json()
        members = body.get("items", body) if isinstance(body, dict) else body
        accounts = []
        for m in members or []:
            ctx = _ctx_of(m)
            if m.get("content_type") == _inbox.ITEM_TYPE or ctx.get("kind") == _reconcile.RECONCILIATION_KIND:
                continue
            full = await client.get(artifact_url(MANTLE_URI, m.get("id")), headers=headers)
            if full.status_code != 200:
                continue
            doc = full.json()
            ctx = _ctx_of(doc)
            ev = ctx.get("evidence") or []
            accounts.append(_reconcile.Account(
                id=str(doc.get("root_id") or doc.get("id")), name=str(ctx.get("title") or doc.get("id"))[:80],
                content=str(doc.get("content") or ""), evidence=[str(e) for e in ev] if isinstance(ev, list) else []))
        if len(accounts) < 2:
            return json.dumps({"error": f"{len(accounts)} account(s) in the collection; a reconciliation needs two or more"})
        result = _reconcile.reconcile(accounts)
        title = f"Reconciliation of {_ctx_of(coll.json()).get('title') or 'the accounts'}"
        made = await client.post(f"{MANTLE_URI}/artifacts", headers=headers, json={
            "container_id": out_to or collection_id, "content_type": "text/markdown",
            "context": json.dumps({"title": title, "kind": _reconcile.RECONCILIATION_KIND,
                                   "sources": [a.id for a in accounts], "result": result}),
            "content": _reconcile.report(result, title)})
        if made.status_code >= 400:
            return json.dumps({"error": f"could not write the reconciliation ({made.status_code})"})
        rec_id = made.json().get("id")
        items = []
        if inbox_to:
            for entry in result["conflicts"]:
                evidence = [a["id"] for v in entry["versions"] for a in v["accounts"]]
                evidence += [e for v in entry["versions"] for e in v["evidence"]]
                ctx = _inbox.new_context(f"Settle: {entry['label']}", _reconcile.conflict_reason(entry),
                                         evidence=[rec_id, *evidence],
                                         source={"artifact_id": rec_id, "kind": "reconciliation"}, by=_who())
                r = await client.post(f"{MANTLE_URI}/artifacts", headers=headers, json={
                    "container_id": inbox_to, "content_type": _inbox.ITEM_TYPE, "context": json.dumps(ctx)})
                if r.status_code < 400:
                    items.append(r.json().get("id"))
    return json.dumps({"reconciliation_id": rec_id, "accounts": result["accounts"],
                       "agreed": len(result["agreed"]), "conflicts": len(result["conflicts"]),
                       "single": len(result["single"]), "inbox_items": items})


# ---------------------------------------------------------------------------
# Building a workflow in its card
# ---------------------------------------------------------------------------

_TRANSFORM_TYPE = "application/vnd.agience.transform+json"


_OPERATOR_TYPE = "application/vnd.agience.operator+json"


def _items(resp) -> list:
    if resp.status_code != 200:
        return []
    body = resp.json()
    return (body.get("items", body) if isinstance(body, dict) else body) or []


#: How many times the catalog asks Mantle for one listing before it says it could not read it.
READ_TRIES = 3


async def _listing(client, url: str, headers: dict, params: Optional[dict] = None):
    """`url`'s items and whether Mantle answered: a refused or failed read is asked again, up to
    READ_TRIES times, so a node that is still starting gives its menu and not an empty one."""
    for attempt in range(READ_TRIES):
        try:
            resp = await client.get(url, headers=headers, params=params)
        except httpx.HTTPError:
            resp = None
        if resp is not None and resp.status_code == 200:
            return _items(resp), True
        if attempt + 1 < READ_TRIES:
            await asyncio.sleep(0.5 * (attempt + 1))
    return [], False


@mcp.tool(
    description=(
        "What a workflow card's builder offers: the operators the caller may invoke (the platform's, "
        "their own, and ones shared with them), each with its inputs; the workflow's steps with "
        "what each links; the workspace; the caller's Inbox; and the recent runs."
    )
)
async def workflow_catalog(workflow_id: str, context: Optional[dict] = None) -> str:
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    me = _get_delegation_user_id()
    async with httpx.AsyncClient(timeout=60) as client:
        card = await client.get(artifact_url(MANTLE_URI, workflow_id), headers=headers)
        if card.status_code != 200:
            return json.dumps({"error": "no such workflow, or you cannot read it"})
        workspace_id = card.json().get("collection_id") or ""
        wf_ctx = _given_ctx(card.json(), context)
        runs_to = str(wf_ctx.get("runs_to") or "")

        async def read(url: str, params: dict) -> list:
            return _items(await client.get(url, headers=headers, params=params))

        async def nothing() -> list:
            return []

        # The workflow view shows its steps once this answers, so the reads that do not depend on one
        # another are asked together: the answer takes as long as the slowest read, not their sum (B-1871).
        # What the platform provides is named by the node, never by what an operator says of itself.
        (listed, platform_read), (found, operators_read), children, run_items, workspaces = await asyncio.gather(
            _listing(client, f"{MANTLE_URI}/artifacts/platform-operators", headers),
            _listing(client, f"{MANTLE_URI}/artifacts/visible", headers, {
                "content_type": _OPERATOR_TYPE, "action": "invoke", "limit": 500}),
            read(artifact_url(MANTLE_URI, workflow_id, "children"), {"links": "*", "limit": 1000}),
            read(artifact_url(MANTLE_URI, runs_to, "children"), {"limit": 200}) if runs_to else nothing(),
            read(f"{MANTLE_URI}/artifacts/visible", {
                "content_type": "application/vnd.agience.workspace+json", "limit": 500}),
        )
        platform = {i["id"]: i.get("slug") or "" for i in listed if i.get("id")}
        # A platform operator the node says the person may invoke is offered even when the listing
        # has not reached it yet, read by its id.
        seen = {m.get("root_id") or m.get("id") for m in found}
        missing = [i["id"] for i in listed if i.get("id") and i.get("may_invoke") and i["id"] not in seen]
        for one in await asyncio.gather(*(client.get(artifact_url(MANTLE_URI, i), headers=headers) for i in missing)):
            if one.status_code == 200:
                found.append(one.json())
        operators = []
        for m in found:
            oid = m.get("root_id") or m.get("id")
            ctx = _ctx_of(m)
            group = "platform" if oid in platform else ("mine" if str(m.get("created_by")) == str(me) else "shared")
            operators.append({"id": oid, "slug": platform.get(oid, ""), "group": group,
                              "title": ctx.get("title") or m.get("name") or "Operator",
                              "description": (ctx.get("description") or m.get("description") or "")[:300],
                              "input_schema": ctx.get("input_schema") or {}})
        operators.sort(key=lambda o: ({"platform": 0, "mine": 1, "shared": 2}[o["group"]], o["title"].lower()))
        # Each step's links, with the name a person knows them by.
        named = {}
        for m in children:
            if m.get("relationship"):
                named[m["relationship"]] = {"id": m.get("root_id") or m.get("id"),
                                            "title": _ctx_of(m).get("title") or m.get("name") or ""}
        titles = {o["id"]: o["title"] for o in operators}
        steps = []
        for s in ((wf_ctx.get("run") or {}).get("steps") or []):
            args = s.get("arguments") or {}
            steps.append({"name": s.get("name") or "", "operator_id": s.get("operator_id") or "",
                          "operator": titles.get(s.get("operator_id"), "") if s.get("operator_id") else "",
                          "arguments": {k: v for k, v in args.items()
                                        if not (isinstance(v, str) and v.startswith(_runs.LINK))},
                          "links": {k: named.get(v[len(_runs.LINK):], {"id": "", "title": "(not readable)"})
                                    for k, v in args.items() if isinstance(v, str) and v.startswith(_runs.LINK)},
                          "legacy": not s.get("operator_id")})
        # The workflow's recent runs, newest first, from its Runs collection.
        recent = []
        for m in run_items:
            if m.get("content_type") == _runs.RUN_TYPE:
                rc = _ctx_of(m)
                recent.append({"id": m.get("root_id") or m.get("id"), "title": rc.get("title"),
                               "status": rc.get("status"), "started_at": rc.get("started_at") or "",
                               "steps": rc.get("steps") or []})
        recent.sort(key=lambda r: r["started_at"], reverse=True)
        own = [w for w in workspaces if str(w.get("created_by")) == str(me)]
        own.sort(key=lambda w: str(w.get("created_time") or ""))
        inbox_id = own[0].get("id") if own else ""
    out = {"workspace_id": workspace_id, "operators": operators, "steps": steps, "inbox_id": inbox_id,
           "runs_to": runs_to, "runs": recent[:5]}
    if not (platform_read and operators_read):
        out["operators_error"] = "Mantle did not list the operators you may invoke; open the menu again."
    return json.dumps(out)


@mcp.tool(
    description=(
        "Add a step to a workflow card: an operator the caller may invoke, with `arguments` (values, "
        "or `$.previous` / `$.steps.<name>` for what an earlier step returned) and `links` (argument "
        "-> artifact id), each kept as a typed link from the workflow rather than an id in a string."
    )
)
async def add_workflow_step(workflow_id: str, operator_id: str, arguments: Optional[dict] = None,
                            links: Optional[dict] = None, name: str = "",
                            context: Optional[dict] = None) -> str:
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=30) as client:
        card = await client.get(artifact_url(MANTLE_URI, workflow_id), headers=headers)
        if card.status_code != 200:
            return json.dumps({"error": "no such workflow, or you cannot read it"})
        doc = card.json()
        ctx = _given_ctx(doc, context)
        run = ctx.get("run") or {}
        if run.get("type") not in (None, "workflow"):
            return json.dumps({"error": "this card runs one step; make it a workflow first"})
        op = await client.get(artifact_url(MANTLE_URI, operator_id), headers=headers)
        if op.status_code != 200 or op.json().get("content_type") != _OPERATOR_TYPE:
            return json.dumps({"error": "no such operator, or you cannot read it"})
        may = await client.get(f"{MANTLE_URI}/grants/my-access", headers=headers,
                               params={"resource_id": operator_id, "action": "invoke"})
        if may.status_code != 200 or not may.json().get("allowed"):
            return json.dumps({"error": "you may not invoke that operator"})
        title = name.strip() or _ctx_of(op.json()).get("title") or "Step"
        key = "s" + uuid.uuid4().hex[:8]
        args = dict(arguments or {})
        for arg, target in (links or {}).items():
            if not target:
                continue
            rel = _runs.link_name(key, arg)
            made = await client.post(f"{MANTLE_URI}/artifacts", headers=headers, json={
                "container_id": workflow_id, "source_artifact_id": target, "relationship": rel})
            if made.status_code >= 400:
                return json.dumps({"error": f"could not link {arg} ({made.status_code}): you may not read it, "
                                            f"or may not change this workflow"})
            args[arg] = _runs.LINK + rel
        step = {"name": title, "key": key, "operator_id": operator_id, "arguments": args}
        ctx["run"] = {**run, "type": "workflow", "steps": [*(run.get("steps") or []), step]}
    # The person's session saves it (BUG-044): the steps are sealed under their key, which this
    # persona's delegation does not open, so a write from here could not keep them.
    return json.dumps({"key": key, "step": step, "run": ctx["run"]})


@mcp.tool(
    description=(
        "Remove step `index` (from 0) from a workflow card, with the links it kept to the artifacts "
        "it works on. The artifacts themselves are untouched."
    )
)
async def remove_workflow_step(workflow_id: str, index: int, context: Optional[dict] = None) -> str:
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=30) as client:
        card = await client.get(artifact_url(MANTLE_URI, workflow_id), headers=headers)
        if card.status_code != 200:
            return json.dumps({"error": "no such workflow, or you cannot read it"})
        ctx = _given_ctx(card.json(), context)
        run = ctx.get("run") or {}
        steps = list(run.get("steps") or [])
        if run.get("type") != "workflow" or not 0 <= index < len(steps):
            return json.dumps({"error": f"this workflow has no step {index + 1}"})
        step = steps.pop(index)
        ctx["run"] = {**run, "steps": steps}
        # The person's session saves the steps (BUG-044); the links the step kept go here.
        removed = 0
        if step.get("key"):
            gone = await client.delete(artifact_url(MANTLE_URI, workflow_id, "links", str(step["key"])),
                                       headers=headers)
            if gone.status_code < 400:
                removed = int(gone.json().get("removed") or 0)
            else:
                log.warning("step removed but its links stay (%s): %s", gone.status_code, workflow_id)
    return json.dumps({"run": ctx["run"], "links_removed": removed})


@mcp.tool(
    description=(
        "Prepare a workflow's Runs collection, where each run is recorded as a Run card: made once, "
        "by the person building the workflow, so a timer that runs it later can record there."
    )
)
async def prepare_runs(workflow_id: str, context: Optional[dict] = None) -> str:
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})
    async with httpx.AsyncClient(timeout=30) as client:
        if isinstance(context, dict) and context:
            # The person's session records `runs_to` on the workflow (BUG-044).
            card = await client.get(artifact_url(MANTLE_URI, workflow_id), headers=headers)
            ctx = _given_ctx(card.json(), context) if card.status_code == 200 else {}
            runs_to = (await _runs_container(client, workflow_id, ctx, "", save=False)
                       if (ctx.get("run") or {}).get("type") == "workflow" else "")
        else:
            runs_to = await _workflow_runs_to(client, workflow_id, headers)
    if not runs_to:
        return json.dumps({"error": "not a workflow you can read, or its Runs collection could not be made"})
    return json.dumps({"runs_to": runs_to})


@mcp.resource("ui://lumen/vnd.agience.run.html")
async def run_viewer_html() -> str:
    """Serve the viewer HTML for vnd.agience.run+json."""
    view_path = pathlib.Path(__file__).parent / "ui" / "application" / "vnd.agience.run+json" / "view.html"
    return view_path.read_text(encoding="utf-8")


@mcp.resource("ui://lumen/vnd.agience.inbox-item.html")
async def inbox_item_viewer_html() -> str:
    """Serve the viewer HTML for vnd.agience.inbox-item+json."""
    view_path = (pathlib.Path(__file__).parent / "ui" / "application" / "vnd.agience.inbox-item+json"
                 / "view.html")
    return view_path.read_text(encoding="utf-8")


def _timer_http() -> "_timers.Http":
    client = httpx.Client(timeout=120)

    def call(method, url, key, body=None):
        try:
            r = client.request(method, url, headers={"Authorization": f"Bearer {key}"}, json=body)
            try:
                return r.status_code, r.json()
            except ValueError:
                return r.status_code, {"text": r.text[:500]}
        except httpx.HTTPError as exc:
            return 599, {"error": type(exc).__name__}

    return _timers.Http(get=lambda u, k: call("GET", u, k),
                        post=lambda u, k, b: call("POST", u, k, b),
                        patch=lambda u, k, b: call("PATCH", u, k, b))


def _events_url() -> str:
    """Mantle's event stream, on ws:// or wss://."""
    base = MANTLE_URI.rstrip("/")
    return ("ws" + base[len("http"):] if base.startswith("http") else base) + "/events"


def _events_connect(url: str, key: str):
    """Open Mantle's event stream with `key` as its bearer."""
    import websockets
    return websockets.connect(url, additional_headers={"Authorization": f"Bearer {key}"},
                              open_timeout=20, ping_interval=30)


def _keep_listeners(store: "_timers.Store", listeners: dict, http: "_timers.Http",
                    connect=None) -> None:
    """One listener for each timer armed here to fire on changes, and none for any other."""
    import asyncio as _asyncio
    from datetime import datetime as _dt, timezone as _tz
    armed = {tid for tid, entry in store.load().items() if entry.get("on") and entry.get("job_grant")}
    for tid in list(listeners):
        if tid not in armed or listeners[tid].done():
            listeners.pop(tid).cancel()
    for tid in sorted(armed - set(listeners)):
        def fire(event, tid=tid):
            return _timers.fire_on_event(store, http, MANTLE_URI, CRYSTAL_URI, _dt.now(_tz.utc),
                                         _timer_tokens, tid, event)
        listeners[tid] = _asyncio.create_task(_timers.listen(
            store, tid, _timer_tokens, connect or _events_connect, _events_url(), fire))


async def _run_timers(store: "_timers.Store") -> None:
    """Fire due timers every `TICK_SECONDS`, and keep a listener on each timer that fires on
    changes, for as long as the process runs."""
    import asyncio as _asyncio
    from datetime import datetime as _dt, timezone as _tz
    http = _timer_http()
    listeners: dict = {}
    while True:
        try:
            report = await _asyncio.to_thread(_timers.fire_due, store, http, MANTLE_URI, CRYSTAL_URI,
                                              _dt.now(_tz.utc), _timer_tokens)
            for timer_id, what in report.items():
                if what not in ("not due", "listening"):
                    log.info("timer %s: %s", timer_id, what)
            _keep_listeners(store, listeners, http)
        except Exception:
            log.warning("timer pass failed", exc_info=True)
        await _asyncio.sleep(_timers.TICK_SECONDS)


@mcp.resource("ui://lumen/vnd.agience.timer.html")
async def timer_viewer_html() -> str:
    """Serve the viewer HTML for vnd.agience.timer+json."""
    view_path = pathlib.Path(__file__).parent / "ui" / "application" / "vnd.agience.timer+json" / "view.html"
    return view_path.read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# Tool: evaluate_output
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Evaluate the quality and accuracy of generated output. "
        "Scores content against criteria like relevance, completeness, "
        "coherence, and factual accuracy."
    )
)
async def evaluate_output(
    content: str,
    criteria: Optional[str] = None,
    reference: Optional[str] = None,
    workspace_id: Optional[str] = None,
) -> str:
    """
    Args:
        content: The generated output to evaluate.
        criteria: Optional JSON string of evaluation criteria and weights.
        reference: Optional reference/ground-truth text to compare against.
        workspace_id: Optional workspace context.
    """
    # Quality/accuracy judgment needs an oracle — execution results, agreement with verified
    # triples, or human confirmation (the verification-mass loop). A judge model would grade this
    # answer path from inside it, which is the thing the path exists to avoid; and lexical-overlap
    # scores are bookkeeping, not capability
    # (metrics-are-not-capability): reporting them as "quality" would be a fabricated evaluation.
    # Human judgments are recorded via submit_feedback instead.
    raise NotImplementedError(
        "evaluate_output awaits a grounded verifier (execution / oracle agreement / "
        "human confirmation); an LLM judge is barred and lexical overlap is not a "
        "quality measurement. Use submit_feedback to record human judgments."
    )


# ---------------------------------------------------------------------------
# Tool: submit_feedback
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Submit evaluation feedback on an artifact. Records the judgment as an "
        "append-only feedback artifact (a confirmation event in the verification-"
        "mass loop: human sentiment is the oracle that raises or lowers a triple's "
        "effective mass). Requires the caller's delegation; the submitter identity "
        "is derived from the verified delegation, never client-asserted."
    )
)
async def submit_feedback(
    artifact_id: str,
    rating: Optional[int] = None,
    feedback: Optional[str] = None,
    workspace_id: Optional[str] = None,
) -> str:
    """
    Args:
        artifact_id: ID of the card being evaluated.
        rating: Numeric quality rating (1-5).
        feedback: Free-text feedback or correction.
        workspace_id: Optional workspace context.
    """
    if rating is None and not (feedback or "").strip():
        return json.dumps({"error": "nothing to record: provide a rating and/or feedback text"})
    if rating is not None and not (1 <= rating <= 5):
        # 1-5 is this tool's declared interface (see Args), not a derived bound.
        return json.dumps({"error": f"rating must be within the declared 1-5 scale, got {rating}"})

    # Caller-supplied artifact_id ⇒ the caller's own delegation, fail closed.
    try:
        headers = _require_user_headers()
    except MissingDelegationError as exc:
        return json.dumps({"error": str(exc)})

    submitted_by = _get_delegation_user_id()
    body = {
        "subject_artifact_id": artifact_id,
        "rating": rating,
        "feedback": (feedback or "").strip() or None,
    }
    context = {
        "content_type": "application/vnd.agience.feedback+json",
        "title": f"feedback on {artifact_id}",
        "operator": "lumen:submit_feedback",
        "subject_artifact_id": artifact_id,
        "source": "human",           # the human oracle — a confirmation event
        "submitted_by": submitted_by,
    }
    payload: dict[str, Any] = {
        "content": json.dumps(body),
        "content_type": "application/vnd.agience.feedback+json",
        "context": json.dumps(context),
    }
    if workspace_id:
        payload["container_id"] = workspace_id

    async with httpx.AsyncClient() as client:
        try:
            resp = await client.post(
                f"{MANTLE_URI}/artifacts", headers=headers, json=payload, timeout=30,
            )
        except Exception as exc:
            return json.dumps({"error": f"feedback persist failed: {type(exc).__name__}"})
    if resp.status_code >= 400:
        return json.dumps({"error": f"feedback persist failed: HTTP {resp.status_code} — {resp.text[:300]}"})
    created = resp.json() if resp.text else {}
    return json.dumps({
        "recorded": True,
        "feedback_artifact_id": created.get("id"),
        "subject_artifact_id": artifact_id,
        "rating": rating,
        "submitted_by": submitted_by,
    }, indent=2)


# ---------------------------------------------------------------------------
# Resource: Transform HTML View
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Tool: install_package
# ---------------------------------------------------------------------------

def _package_block(pkg_ctx: dict) -> dict:
    """The `package` manifest out of an artifact's context, wherever the stored context holds it.

    Mantle stores a caller's keys at the top level, beside the facets the store owns, so
    `POST /artifacts` carrying `{"package": {...}}` stores `package` there. A row that no write
    through mantle's `mint_context` has touched can hold it under `caller` instead —
    `{addressing, caller: {package: {...}}, minted, minted_by, provenance}` — and a top-level read
    of that row finds no manifest. Measured against production, `install_package` read only the
    top level and answered "Artifact is not a package (missing context.package)" for a row that
    carried the block under `caller`.

    A non-empty top-level block wins; otherwise the block under `caller` is read. An empty `{}`
    carries no id, version or contents, so it is not a package in either place.
    """
    if not isinstance(pkg_ctx, dict):
        return {}
    flat = pkg_ctx.get("package")
    if isinstance(flat, dict) and flat:
        return flat
    caller = pkg_ctx.get("caller")
    nested = caller.get("package") if isinstance(caller, dict) else None
    return nested if isinstance(nested, dict) and nested else {}


@mcp.tool(
    description=(
        "Install a package into a target workspace. "
        "Reads the package manifest, resolves MCP server dependencies "
        "(creating missing server artifacts), copies content artifacts "
        "into the workspace, and rewrites package-scoped references to "
        "local IDs. Dispatched from the package type's invoke operation."
    )
)
async def install_package(
    transform_id: str,
    workspace_id: Optional[str] = None,
    target_workspace_id: Optional[str] = None,
    dry_run: bool = False,
) -> str:
    """Install the package artifact ``transform_id`` into ``target_workspace_id``.

    ``transform_id`` is the package manifest artifact ID (named that way
    because it's what the operation dispatcher injects as the invoke
    subject). ``target_workspace_id`` defaults to ``workspace_id`` if
    omitted.
    """
    target_ws = target_workspace_id or workspace_id
    if not target_ws:
        return json.dumps({"error": "target_workspace_id (or workspace_id) required"})

    async with httpx.AsyncClient() as client:
        # 1. Fetch the package manifest.
        pkg = await _get_artifact(client, workspace_id or target_ws, transform_id)
        pkg_ctx = pkg.get("context") or {}
        if isinstance(pkg_ctx, str):
            try:
                pkg_ctx = json.loads(pkg_ctx)
            except json.JSONDecodeError:
                return json.dumps({"error": "Package context is not valid JSON"})

        pkg_block = _package_block(pkg_ctx)
        if not pkg_block:
            return json.dumps({"error": "Artifact is not a package (missing context.package "
                                        "or context.caller.package)"})

        pkg_id = pkg_block.get("id") or "unknown"
        pkg_version = pkg_block.get("version") or "0.0.0"
        contents = pkg_block.get("contents") or []
        deps = (pkg_block.get("dependencies") or {}).get("servers") or []
        linking = (pkg_block.get("install") or {}).get("linking") or []

        plan: dict[str, Any] = {
            "package_id": pkg_id,
            "package_version": pkg_version,
            "target_workspace_id": target_ws,
            "servers": {"existing": [], "would_create": [], "created": []},
            "artifacts": {"ref_map": {}, "created": []},
            "rewrites_applied": 0,
        }

        # 2. Resolve server dependencies. Check each required server and
        #    record whether we'd create it or it already exists.
        existing_servers = await _list_workspace_servers(client, target_ws)
        existing_by_name = {s.get("name"): s for s in existing_servers if s.get("name")}

        for dep in deps:
            name = dep.get("name")
            if not name:
                continue
            if name in existing_by_name:
                plan["servers"]["existing"].append(name)
                continue
            if dry_run:
                plan["servers"]["would_create"].append(name)
                continue
            try:
                created = await _create_server_artifact(client, target_ws, dep)
                plan["servers"]["created"].append({
                    "name": name,
                    "artifact_id": created.get("id"),
                })
            except Exception as exc:  # noqa: BLE001
                log.warning("Failed to create server dependency %s: %s", name, exc)
                plan["servers"]["created"].append({"name": name, "error": str(exc)})

        # 3. Copy content artifacts into the target workspace, building a
        #    ref_map from package-scoped ref -> new local artifact_id.
        ref_map: dict[str, str] = {}
        for entry in contents:
            ref = entry.get("artifact_ref")
            src_id = entry.get("artifact_id")
            if not ref or not src_id:
                continue
            if dry_run:
                ref_map[ref] = f"<pending:{src_id}>"
                continue
            try:
                new_id = await _copy_artifact_to_workspace(
                    client, src_id, target_ws, role=entry.get("role"),
                )
                ref_map[ref] = new_id
                plan["artifacts"]["created"].append({
                    "ref": ref, "role": entry.get("role"), "artifact_id": new_id,
                })
            except Exception as exc:  # noqa: BLE001
                log.warning("Failed to copy artifact %s: %s", src_id, exc)
                plan["artifacts"]["created"].append({
                    "ref": ref, "role": entry.get("role"), "error": str(exc),
                })

        plan["artifacts"]["ref_map"] = ref_map

        # 4. Apply link rewriting so imported artifacts reference each other
        #    by new local ID rather than package-scoped URI.
        if not dry_run:
            for rule in linking:
                from_ref = rule.get("from_ref")
                if from_ref not in ref_map:
                    continue
                new_id = ref_map[from_ref]
                rewrites = rule.get("rewrite") or []
                for r in rewrites:
                    path = r.get("path")
                    value_template = r.get("value") or ""
                    # Single supported pattern: ${workspace_artifact_id(<ref>)}
                    # resolves to the freshly-copied artifact ID for that ref.
                    resolved = _resolve_rewrite_value(value_template, ref_map)
                    if path and resolved is not None:
                        try:
                            await _patch_artifact_path(
                                client, target_ws, new_id, path, resolved,
                            )
                            plan["rewrites_applied"] += 1
                        except Exception as exc:  # noqa: BLE001
                            log.warning(
                                "Rewrite failed (%s.%s): %s", new_id, path, exc,
                            )

        plan["status"] = "dry_run" if dry_run else "installed"
        return json.dumps(plan, indent=2)


async def _list_workspace_servers(
    client: httpx.AsyncClient, workspace_id: str,
) -> list[dict]:
    """List MCP server artifacts already in the target workspace."""
    try:
        resp = await client.get(
            artifact_url(MANTLE_URI, workspace_id, "children"),
            headers=_require_user_headers(),
            params={"content_type": "application/vnd.agience.mcp-server+json"},
            timeout=30,
        )
        if resp.status_code != 200:
            return []
        data = resp.json()
        artifacts = data if isinstance(data, list) else data.get("artifacts", [])
        out: list[dict] = []
        for a in artifacts:
            ctx = a.get("context") or {}
            if isinstance(ctx, str):
                try:
                    ctx = json.loads(ctx)
                except json.JSONDecodeError:
                    ctx = {}
            out.append({"id": a.get("id"), "name": ctx.get("name"), "context": ctx})
        return out
    except Exception:
        return []


async def _create_server_artifact(
    client: httpx.AsyncClient, workspace_id: str, dep: dict,
) -> dict:
    """Create a vnd.agience.mcp-server+json artifact from a package dep entry."""
    ctx = {
        "name": dep.get("name"),
        "transport": dep.get("transport", "http"),
    }
    if dep.get("endpoint"):
        ctx["endpoint"] = dep["endpoint"]
    if dep.get("repo_url"):
        ctx["repo_url"] = dep["repo_url"]
    payload = {
        "content_type": "application/vnd.agience.mcp-server+json",
        "context": ctx,
        "workspace_id": workspace_id,
    }
    resp = await client.post(
        f"{MANTLE_URI}/artifacts",
        headers=_require_user_headers(),
        json=payload,
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json()


async def _copy_artifact_to_workspace(
    client: httpx.AsyncClient,
    source_id: str,
    target_workspace_id: str,
    role: Optional[str] = None,
) -> str:
    """Copy a source artifact's content + context into a new artifact in the target workspace.

    Returns the new artifact ID. Adds ``package_role`` to the copy's
    context for traceability.
    """
    # Fetch via collection-batch so we can read from either workspace or
    # published collection.
    # Same three faults as the fallback above, and this one was missed on the first pass:
    # there is no `collections` plane, the field is `artifact_ids`, and the response is the
    # `{items, …}` envelope rather than a bare list. This copy `raise_for_status`es, so
    # it failed loudly where the other failed silently — which is why only one of the two
    # was noticed.
    batch = await client.post(
        f"{MANTLE_URI}/artifacts/batch",
        headers=_require_user_headers(),
        json={"artifact_ids": [source_id]},
        timeout=30,
    )
    batch.raise_for_status()
    body = batch.json()
    results = body.get("items", []) if isinstance(body, dict) else (body or [])
    if not results:
        raise ValueError(f"Source artifact {source_id} not found")
    source = results[0]

    ctx = source.get("context") or {}
    if isinstance(ctx, str):
        try:
            ctx = json.loads(ctx)
        except json.JSONDecodeError:
            ctx = {}
    if role:
        ctx["package_role"] = role

    payload = {
        "content_type": source.get("content_type"),
        "context": ctx,
        "content": source.get("content") or "",
        "workspace_id": target_workspace_id,
    }
    resp = await client.post(
        f"{MANTLE_URI}/artifacts",
        headers=_require_user_headers(),
        json=payload,
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json().get("id")


def _resolve_rewrite_value(template: str, ref_map: dict[str, str]) -> Optional[str]:
    """Resolve ``${workspace_artifact_id(<ref>)}`` tokens in a rewrite value.

    Returns None if the template references a ref that's not in ref_map.
    """
    import re
    match = re.match(
        r"^\$\{workspace_artifact_id\(([^)]+)\)\}$", template.strip(),
    )
    if not match:
        # Literal value; passthrough.
        return template
    ref = match.group(1).strip().strip("'\"")
    return ref_map.get(ref)


async def _patch_artifact_path(
    client: httpx.AsyncClient,
    workspace_id: str,
    artifact_id: str,
    path: str,
    value: Any,
) -> None:
    """Set a dotted path inside an artifact's context to *value* (PATCH merge)."""
    artifact = await _get_artifact(client, workspace_id, artifact_id)
    ctx = artifact.get("context") or {}
    if isinstance(ctx, str):
        try:
            ctx = json.loads(ctx)
        except json.JSONDecodeError:
            ctx = {}

    # Walk the dotted path, creating dicts as needed.
    parts = path.split(".")
    node: dict = ctx
    for key in parts[:-1]:
        if not isinstance(node.get(key), dict):
            node[key] = {}
        node = node[key]
    node[parts[-1]] = value

    await client.patch(
        artifact_url(MANTLE_URI, artifact_id),
        headers=_require_user_headers(),
        json={"context": ctx},
        timeout=30,
    )


# ---------------------------------------------------------------------------
# Tool: export_package
# ---------------------------------------------------------------------------

@mcp.tool(
    description=(
        "Populate a package manifest from workspace contents. "
        "Walks the named workspace (or subset by artifact_ids), generates "
        "stable package-scoped references, and updates the package artifact's "
        "context.package.contents + dependencies.servers. Dispatched from "
        "the package type's export operation."
    )
)
async def export_package(
    transform_id: str,
    workspace_id: Optional[str] = None,
    artifact_ids: Optional[list[str]] = None,
) -> str:
    """Populate package ``transform_id`` with contents from ``workspace_id``.

    Only inspects live artifacts in the workspace; archived artifacts are
    skipped. Server dependencies are inferred from each
    transform artifact's ``server`` relationship edge.
    """
    ws = workspace_id
    if not ws:
        return json.dumps({"error": "workspace_id required"})

    async with httpx.AsyncClient() as client:
        # 1. Read the package manifest.
        pkg = await _get_artifact(client, ws, transform_id)
        pkg_ctx = pkg.get("context") or {}
        if isinstance(pkg_ctx, str):
            try:
                pkg_ctx = json.loads(pkg_ctx)
            except json.JSONDecodeError:
                return json.dumps({"error": "Package context is not valid JSON"})
        pkg_block = pkg_ctx.get("package") or {}
        pkg_id = pkg_block.get("id")
        if not pkg_id:
            return json.dumps({"error": "Package is missing context.package.id"})

        # 2. List workspace artifacts (filtered if artifact_ids given).
        artifacts = await _list_workspace_artifacts(client, ws)
        if artifact_ids:
            wanted = set(artifact_ids)
            artifacts = [a for a in artifacts if a.get("id") in wanted]

        # 3. Build contents[] and dependencies.servers[].
        contents: list[dict[str, Any]] = []
        server_names: set[str] = set()

        for a in artifacts:
            aid = a.get("id")
            ctype = a.get("content_type") or ""
            if ctype == "application/vnd.agience.package+json":
                continue  # don't include the package itself in its own contents
            ctx = a.get("context") or {}
            if isinstance(ctx, str):
                try:
                    ctx = json.loads(ctx)
                except json.JSONDecodeError:
                    ctx = {}

            role = _infer_package_role(ctype, ctx)
            slug = ctx.get("slug") or (ctx.get("title") or aid).lower().replace(" ", "-")
            contents.append({
                "artifact_ref": f"agience://packages/{pkg_id}/{role}/{slug}",
                "artifact_id": aid,
                "role": role,
                "content_type": ctype,
                "slug": slug,
            })

            # Harvest server dependencies from the transform's context.
            # Per Step 1.6, typed relationships live on the artifact's context
            # rather than as separate Arango edges. Transform context carries
            # `run.server_artifact_id` (the canonical field that
            # operation_dispatcher already prefers).
            if ctype == "application/vnd.agience.transform+json":
                run_block = ctx.get("run") or (ctx.get("order") or {}).get("run") or {}
                if isinstance(run_block, dict):
                    server_id = run_block.get("server_artifact_id") or run_block.get("server")
                    if isinstance(server_id, str) and server_id:
                        server_names.add(server_id)

        # 4. Merge into the existing package context (preserve publisher,
        #    version, etc. that the author set manually).
        pkg_block["contents"] = contents
        deps = pkg_block.setdefault("dependencies", {})
        existing_deps = deps.get("servers") or []
        existing_ids = {d.get("artifact_id") for d in existing_deps if d.get("artifact_id")}
        for server_id in sorted(server_names):
            if server_id not in existing_ids:
                existing_deps.append({"artifact_id": server_id})
        deps["servers"] = existing_deps

        pkg_ctx["package"] = pkg_block

        # 5. Write back to the package artifact.
        await client.patch(
            artifact_url(MANTLE_URI, transform_id),
            headers=_require_user_headers(),
            json={"context": pkg_ctx},
            timeout=30,
        )

        return json.dumps({
            "status": "exported",
            "package_id": pkg_id,
            "contents_count": len(contents),
            "server_deps_count": len(existing_deps),
        }, indent=2)


async def _list_workspace_artifacts(
    client: httpx.AsyncClient, workspace_id: str,
) -> list[dict]:
    resp = await client.get(
        artifact_url(MANTLE_URI, workspace_id, "children"),
        headers=_require_user_headers(),
        timeout=30,
    )
    resp.raise_for_status()
    data = resp.json()
    return data if isinstance(data, list) else data.get("artifacts", [])


def _infer_package_role(content_type: str, context: dict) -> str:
    """Infer a package role string from content type + context."""
    if content_type == "application/vnd.agience.transform+json":
        return "transform"
    if content_type == "application/vnd.agience.mcp-server+json":
        return "server"
    if content_type == "application/vnd.agience.prompts+json":
        return "prompt"
    if content_type.startswith("text/markdown"):
        return "docs"
    ctx_type = context.get("type")
    if ctx_type == "prompt":
        return "prompt"
    if ctx_type == "docs":
        return "docs"
    return "artifact"


# ---------------------------------------------------------------------------
# Resources: HTML Views
# ---------------------------------------------------------------------------

@mcp.resource("ui://lumen/vnd.agience.transform.html")
async def transform_html_view() -> str:
    """Standalone MCP Apps HTML view for vnd.agience.transform+json artifacts."""
    view_path = pathlib.Path(__file__).parent / "ui" / "application" / "vnd.agience.transform+json" / "view.html"
    return view_path.read_text(encoding="utf-8")


@mcp.resource("ui://lumen/vnd.agience.evaluation.html")
async def evaluation_viewer_html() -> str:
    """Serve the viewer HTML for vnd.agience.evaluation+json."""
    view_path = pathlib.Path(__file__).parent / "ui" / "application" / "vnd.agience.evaluation+json" / "view.html"
    return view_path.read_text(encoding="utf-8")


@mcp.resource("ui://lumen/vnd.agience.llm-connection.html")
async def llm_connection_viewer_html() -> str:
    """Serve the viewer HTML for vnd.agience.llm-connection+json."""
    view_path = pathlib.Path(__file__).parent / "ui" / "application" / "vnd.agience.llm-connection+json" / "view.html"
    return view_path.read_text(encoding="utf-8")


@mcp.resource("ui://lumen/vnd.agience.prompt.html")
async def prompt_viewer_html() -> str:
    """Serve the viewer HTML for vnd.agience.prompt+json.

    The platform adopts Lumen's richer overlay for the prompt type: the facet
    content-types build auto-derives `resource_uri: ui://lumen/vnd.agience.prompt.html`
    from this view.html, so it must be served here for McpAppHost to load it.
    """
    view_path = pathlib.Path(__file__).parent / "ui" / "application" / "vnd.agience.prompt+json" / "view.html"
    return view_path.read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# Standard server interface (used by _host and standalone)
# ---------------------------------------------------------------------------

def create_server_app():
    """Return the Lumen ASGI app with verified middleware and startup hooks. The outer layer keeps
    the delegation Origin narrowed to Lumen, for a per-hop exchange (`agience_chorus._hop`)."""
    from agience_chorus import _hop
    return _hop.KeepNarrowed(_auth.create_app(mcp), _auth)


async def server_startup() -> None:
    """Run Lumen startup tasks. The trust map is on disk; nothing to fetch."""
    await _auth.startup()
    store = _timer_store()
    if store is not None:
        import asyncio as _asyncio
        _asyncio.get_running_loop().create_task(_run_timers(store))
        log.info("lumen: timers firing from %s", store.path)
    else:
        log.info("lumen: no timers on this node (LUMEN_TIMERS_DIR is not set)")
    # Stands lumen up as the conversation-tekton provider (op.respond/op.act/op.learn/op.thought)
    # over the ground plane, so other nodes can reach it. Dark by default — with no carrier wired,
    # the provider does not start and ember honestly refuses op.respond rather than fabricating one;
    # wiring a live carrier is a separate deploy step. This never breaks boot.
    try:
        import agience_chorus.lumen.reach_provider as _reach_provider   # lumen-local
        _rc = _reach_provider.serve_respond_if_configured()
        # This log names its transport explicitly because there are two independent ones: the host
        # wires an in-process responder so aria's chat can answer (logged separately by
        # `personas.py` as "conversation carrier wired -> lumen op.respond"), while this is the
        # ground-plane provider that lets other nodes reach this lumen over the mesh. The two can
        # report opposite states in the same boot without contradicting each other.
        log.info("lumen: op.respond MESH provider %s",
                 "LIVE on the ground plane" if _rc is not None
                 else "dark — no ground-plane carrier (the in-process chat responder is separate "
                      "and wired by the host; this is the mesh-facing half, a gated follow-up)")
    except Exception as exc:  # provider wiring must never break startup
        log.info("lumen: op.respond reach provider not started (%s)", type(exc).__name__)


# ---------------------------------------------------------------------------
# Self-registration (GENESIS-NEXT §B1.10): this persona owns its registration.
# The host holds no roster — it calls each persona's register(). PERSONA is the
# single source of truth for {name, role, endpoint}; register() self-registers
# with Mantle (server record) + the crystal gateway (owned types).
# ---------------------------------------------------------------------------
PERSONA = {
    "name": "lumen",
    "kind": "tekton",
    "role": "Wisdom & Inference",
    "endpoint": "/lumen/mcp",
    "client_id": LUMEN_CLIENT_ID,
}

# The organons this tekton uses, wired in at assembly by the composition adapter (module-attr <- op).
# The tekton declares what it needs; the adapter resolves the impl and injects it — so this file
# imports no crystal (a tekton is an impartial part; crystal collects/assembles it).
# No shim organons: op.reason is local (`import reasoning`), op.retrieve is reached from sage (above).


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
    log.info("Starting agience-server-lumen � transport=%s port=%s", MCP_TRANSPORT, MCP_PORT)
    if MCP_TRANSPORT == "streamable-http":
        import uvicorn
        uvicorn.run(create_server_app(), host=MCP_HOST, port=MCP_PORT)
    else:
        mcp.run()
