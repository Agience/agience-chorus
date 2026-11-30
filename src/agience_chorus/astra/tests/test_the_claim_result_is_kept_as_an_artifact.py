"""FR-044: a claim check given a workspace keeps its result there as an authorship-claim artifact, bound to the
checked document by id and to its text by hash."""

import asyncio
import json

from agience_chorus.astra import authorship as a
from agience_chorus.astra import server


def test_the_result_is_kept_with_the_document_and_its_version(monkeypatch):
    text = "typed here"
    record = a.apply_write(None, "", text, a.TYPED)
    doc = {"id": "doc-1", "created_by": "u1",
           "context": json.dumps({"title": "Essay", "authorship": {"record": record, "text_hash": a.version_hash(text)}})}
    made = []

    async def read(_id):
        return doc, text, "etag-1"

    async def create(workspace_id, context, content):
        made.append((workspace_id, context, json.loads(content)))
        return {"id": "res-1"}

    monkeypatch.setattr(server, "_read_document", read)
    monkeypatch.setattr(server, "_create_workspace_artifact", create)
    answer = json.loads(asyncio.run(server.check_authorship_claim("doc-1", workspace_id="ws-1")))

    assert answer["passed"] and answer["result_artifact_id"] == "res-1"
    ws, context, content = made[0]
    assert ws == "ws-1" and context["content_type"] == server.AUTHORSHIP_CLAIM_CT
    assert context["subject_artifact_id"] == "doc-1" and context["version_hash"] == a.version_hash(text)
    assert context["passed"] is True and content["version_hash"] == a.version_hash(text)


def test_without_a_workspace_nothing_is_kept(monkeypatch):
    async def read(_id):
        return {"id": "doc-1", "created_by": "u1", "context": "{}"}, "x", None

    async def create(*_args):
        raise AssertionError("a result was kept without a workspace")

    monkeypatch.setattr(server, "_read_document", read)
    monkeypatch.setattr(server, "_create_workspace_artifact", create)
    answer = json.loads(asyncio.run(server.check_authorship_claim("doc-1")))
    assert not answer["passed"] and "result_artifact_id" not in answer
