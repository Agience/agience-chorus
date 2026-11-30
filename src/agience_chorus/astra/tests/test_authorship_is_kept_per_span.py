"""FR-044: each span of a document keeps where it came from, and the no-AI claim is checked against that record."""

from agience_chorus.astra import authorship as a

OP = {"operator": "rewrite", "model": "m1", "prompt": "make it formal"}


def kinds(record, text):
    out = []
    for start, end, i in record["spans"]:
        out.append((text[start:end], record["origins"][i]["kind"]))
    return out


def test_typed_text_is_one_typed_span():
    r = a.apply_write(None, "", "hello world", a.TYPED)
    assert kinds(r, "hello world") == [("hello world", "typed")]


def test_an_ai_rewrite_of_typed_text_makes_it_operator_and_leaves_the_rest():
    r = a.apply_write(None, "", "one two three", a.TYPED)
    r = a.apply_write(r, "one two three", "one TWO three", a.origin_of(OP))
    assert kinds(r, "one TWO three") == [("one ", "typed"), ("TWO", "operator"), (" three", "typed")]


def test_a_typed_fix_inside_an_ai_span_leaves_the_rest_operator():
    r = a.apply_write(None, "", "abcdef", a.origin_of(OP))
    r = a.apply_write(r, "abcdef", "abXdef", a.TYPED)
    assert kinds(r, "abXdef") == [("ab", "operator"), ("X", "typed"), ("def", "operator")]


def test_a_paste_carries_its_source_and_does_not_touch_text_around_it():
    r = a.apply_write(None, "", "start end", a.TYPED)
    new = "start quoted end"
    r = a.apply_write(r, "start end", new, a.TYPED, pastes=[(0, len(new), {"url": "https://example.org"})])
    assert kinds(r, new) == [("start ", "typed"), ("quoted ", "pasted"), ("end", "typed")]
    assert r["origins"][r["spans"][1][2]]["source"] == {"url": "https://example.org"}


def test_an_operator_write_is_never_counted_as_pasted():
    r = a.apply_write(None, "", "xy", a.origin_of(OP), pastes=[(0, 2, {"app": "clipboard"})])
    assert kinds(r, "xy") == [("xy", "operator")]


def test_text_from_before_the_record_is_unrecorded():
    r = a.apply_write(None, "old", "old new", a.TYPED)
    assert kinds(r, "old new") == [("old", "unrecorded"), (" new", "typed")]


def test_the_summary_shows_the_ai_share_beside_the_rest():
    r = a.apply_write(None, "", "aaaaaaaaab", a.TYPED)
    r = a.apply_write(r, "aaaaaaaaab", "aaaaaaaaaZ", a.origin_of(OP))
    s = a.summary(r, "aaaaaaaaaZ")
    assert s["share"] == {"typed": 0.9, "pasted": 0.0, "operator": 0.1, "unrecorded": 0.0}
    assert s["operators"] == [{"operator": "rewrite", "model": "m1"}]


def test_the_claim_fails_on_any_operator_span_however_small():
    text = "x" * 999 + "Z"
    r = a.apply_write(None, "", "x" * 1000, a.TYPED)
    r = a.apply_write(r, "x" * 1000, text, a.origin_of(OP))
    c = a.claim_check(r, text, owned=lambda _id: True)
    assert not c["passed"]
    assert [f["reason"] for f in c["failures"]] == ["written or changed by an operator"]
    ai = [x for x in c["assertions"][0]["data"]["actions"] if x.get("digitalSourceType")]
    assert ai[0]["region"] == {"type": "text", "start": 999, "end": 1000}


def test_the_claim_passes_on_typed_text_and_the_authors_own_pasted_work():
    r = a.apply_write(None, "", "mine", a.TYPED)
    r = a.apply_write(r, "mine", "mine reused", a.TYPED, pastes=[(4, 11, {"artifact": "own-1"})])
    c = a.claim_check(r, "mine reused", owned=lambda art: art == "own-1")
    assert c["passed"] and c["failures"] == []
    assert c["version_hash"] == a.version_hash("mine reused") and c["limit"] == a.LIMIT


def test_the_claim_fails_on_text_pasted_from_elsewhere_or_unrecorded():
    r = a.apply_write(None, "", "a b", a.TYPED, pastes=[(2, 3, {"url": "https://example.org"})])
    assert a.claim_check(r, "a b", owned=lambda _id: False)["failures"][0]["reason"] == \
        "pasted from url:https://example.org"
    assert not a.claim_check(None, "untracked", owned=lambda _id: True)["passed"]


def test_a_record_that_does_not_cover_the_text_is_refused():
    r = a.apply_write(None, "", "abc", a.TYPED)
    try:
        a.apply_write(r, "abcd", "abcde", a.TYPED)
    except ValueError:
        return
    raise AssertionError("a record of the wrong length was taken")


def test_a_persons_own_delegation_is_typed():
    assert a.origin_from_claims({"sub": "u1", "act": {"sub": "astra"}}) == a.TYPED


def test_an_agent_job_or_grant_key_is_operator():
    assert a.origin_from_claims({"sub": "u1", "job_grant": "g1"})["operator"] == "g1"
    assert a.origin_from_claims({"sub": "u1", "parent": "agent-7"})["operator"] == "agent-7"
    assert a.origin_from_claims({}, grant_key=True)["operator"] == "grant-key"
    assert a.origin_from_claims(None)["kind"] == "operator"


def test_a_declared_operator_wins_over_a_person_delegation():
    o = a.origin_from_claims({"sub": "u1"}, declared={"operator": "rewrite", "model": "m1"})
    assert o == {"kind": "operator", "operator": "rewrite", "model": "m1", "prompt": None}
