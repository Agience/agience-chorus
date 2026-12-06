"""`op.bundle.observe` + `op.bundle.condense` — the producer half of the distribution path.

Information moves by tektons, organons and facets only, never by a script run by hand outside a
capability. `test_the_tekton_reproduces_every_shipped_payload_BYTE_FOR_BYTE` is the load-bearing
equivalence this rests on: a producer that yields different bytes than what is shipped is a fork, not
this path, and a fork in a sha means every shipped payload silently stops matching.

Each test states the failure mode it would catch.
"""
from __future__ import annotations

import json
import pathlib
import subprocess
import sys

import pytest

HERE = pathlib.Path(__file__).resolve()
SERAPH = HERE.parents[1]
CHORUS = HERE.parents[4]                             # …/<repo>/src/agience_chorus/seraph/tests -> <repo>


def _workspace() -> pathlib.Path:
    """The directory the spec's paths are relative to — DISCOVERED, not counted.

    `bundle_spec.json` declares each module by a workspace-relative path (`agience-crystal/src/...`),
    so the root has to be a directory holding every repository it names. Two layouts do that and
    they are not the same shape:

      a developer workspace   <root>/agience-chorus, <root>/agience-crystal, ...
      CI                      <repo>/.siblings/agience-crystal, plus `agience-chorus` linked in

    `actions/checkout` cannot write above the workspace, so in CI the siblings sit UNDER the repo
    and a counted `parents[4]` lands on a directory that has `agience-chorus` and nothing else —
    which is why every crystal-sourced module reported "declared source is not at ...".

    The required names are read off the spec rather than listed here, so a group that starts
    sourcing from a third repository cannot silently pick a root that lacks it.
    """
    spec = json.loads((SERAPH / "bundle_spec.json").read_text(encoding="utf-8"))
    needed = {rel.split("/")[0] for d in spec.values() for rel in d["modules"].values()}
    for cand in (HERE.parents[5], CHORUS / ".siblings"):
        if all((cand / n).is_dir() for n in needed):
            return cand
    return HERE.parents[5]                           # nothing satisfies it; fail loudly downstream


WORKSPACE = _workspace()
BUNDLES = CHORUS / "src" / "agience_chorus" / "bundles"   # built here, from chorus source;
#                                                    inside the package so the wheel carries them

sys.path.insert(0, str(SERAPH))
sys.path.insert(0, str(WORKSPACE / "agience-prism" / "py" / "src"))

from agience_chorus.seraph import bundling  # noqa: E402

pytestmark = pytest.mark.skipif(
    not (WORKSPACE / "agience-chorus" / "src" / "agience_chorus" / "seraph"
         / "bundle_spec.json").is_file(),
    reason="this repository's own src/agience_chorus/seraph/bundle_spec.json is missing")


def _shipped() -> dict:
    return {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in BUNDLES.glob("*.json")}


#: The command that rebuilds one group; the CLI stays in observe.
REBUILD = "python agience-observe/build_bundles.py %s"


def _source_sha(root: pathlib.Path, rel: str) -> str:
    """The last commit that touched a declared module, short form, from its own repo."""
    repo, _, path = rel.partition("/")
    out = subprocess.run(["git", "-C", str(root / repo), "log", "-1", "--format=%h", "--", path],
                         capture_output=True, text=True)
    return out.stdout.strip() or "uncommitted"


def _stale_report(root: pathlib.Path, produced: dict, shipped: dict, groups) -> str:
    """One line per stale group: the bundle, each module whose text moved (its source path and
    sha), and the command that rebuilds that group."""
    spec = json.loads((root / bundling.SPEC_NAME).read_text(encoding="utf-8"))
    lines = []
    for g in sorted(groups):
        now = produced.get(g, {}).get("modules", {})
        was = shipped.get(g, {}).get("modules", {})
        mods = ["%s (%s at %s)" % (n, spec[g]["modules"][n], _source_sha(root, spec[g]["modules"][n]))
                for n in sorted(set(now) | set(was)) if now.get(n) != was.get(n)]
        lines.append("bundle %s is STALE: module %s. Rebuild it: %s"
                     % (g, ", ".join(mods) or "text unchanged, another field moved", REBUILD % g))
    return "; ".join(lines)


# ── the equivalence ──────────────────────────────────────────────────────────────────────────
def test_the_tekton_reproduces_every_shipped_payload_BYTE_FOR_BYTE():
    """The one that matters: the organon+tekton must reproduce every shipped payload exactly, byte
    for byte — anything else forks the distribution path instead of producing it.

    Compared as whole payloads, not just shas — a sha agreeing while a field differs would mean the
    canonical form is ignoring that field, which is a worse finding than a mismatch.

    Fails if normalisation differs, sort order differs, or a declared field is dropped.
    """
    produced = {b["group"]: b for b in bundling.condense(bundling.observe(str(WORKSPACE)))}
    shipped = _shipped()
    assert set(produced) == set(shipped), (
        "the produced groups differ from the shipped ones: %s vs %s"
        % (sorted(produced), sorted(shipped)))
    differing = [g for g in sorted(shipped) if produced[g] != shipped[g]]
    assert not differing, _stale_report(WORKSPACE, produced, shipped, differing)


def test_the_sha_comes_from_PRISMS_canonical_form_not_a_local_definition():
    """The runner verifies with `bundle_canonical`. A second definition here would be a second
    declaration of what was signed, free to drift — and drift in a sha is silent.

    Fails if the sha hashes `json.dumps(bundle)` directly: that would agree with itself forever and
    disagree with every consumer.
    """
    import hashlib
    from prism.crystal_model import bundle_canonical
    produced = bundling.condense(bundling.observe(str(WORKSPACE), groups=["bundling"]))[0]
    body = {k: v for k, v in produced.items() if k != "sha256"}
    assert produced["sha256"] == hashlib.sha256(bundle_canonical(body)).hexdigest()


# ── the organon reaches, and does not interpret ──────────────────────────────────────────────
def test_the_organon_returns_RAW_text_and_the_tekton_normalises():
    """The split that is not cosmetic: normalisation decides what gets signed, so it belongs to the
    condensation. If the reach normalised, the source could not move (a git remote, a mesh peer)
    without the canonicalisation moving with it.

    Fails if `.replace("\\r\\n", "\\n")` migrates into `observe`. Proven by feeding the tekton CRLF
    text and watching the sha match the LF form — with a control that the fixture really is CRLF, so
    the test cannot pass by there being no CRLF to normalise.
    """
    lf = {"group": "g", "entry_module": "m", "register_fns": [], "host_seams": [],
          "modules": {"m": "a = 1\nb = 2\n"}, "paths": {"m": "x.py"}}
    crlf = dict(lf, modules={"m": "a = 1\r\nb = 2\r\n"})
    assert "\r\n" in crlf["modules"]["m"], "control: the fixture is not actually CRLF"
    assert bundling.condense([lf])[0]["sha256"] == bundling.condense([crlf])[0]["sha256"], (
        "a CRLF checkout and an LF checkout produced two different bundles for identical source")
    assert bundling.condense([crlf])[0]["modules"]["m"] == lf["modules"]["m"]


def test_the_organon_REFUSES_a_moved_module_instead_of_searching_by_basename():
    """Resolving `operators` by filename finds two files — `sage/operators.py` and
    `iris/comms/operators.py`. A search would silently pick one: the duplicate-basename substitution
    that lets pytest quietly swap one module for another.

    Fails if a fallback search is added for when a declared path misses.
    """
    tmp_spec = {"g": {"entry_module": "m", "host_seams": [], "register_fns": [],
                      "modules": {"m": "agience-chorus/src/seraph/DOES-NOT-EXIST.py"}}}
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        root = pathlib.Path(d)
        (root / "agience-chorus" / "src" / "agience_chorus" / "bundles").mkdir(parents=True)
        (root / "agience-chorus" / "src" / "agience_chorus" / "seraph").mkdir(parents=True)
        (root / "agience-chorus" / "src" / "agience_chorus" / "seraph" / "bundle_spec.json").write_text(json.dumps(tmp_spec),
                                                                  encoding="utf-8")
        with pytest.raises(FileNotFoundError) as e:
            bundling.observe(str(root))
    assert "DOES-NOT-EXIST" in str(e.value) and "basename" in str(e.value)


def test_an_unknown_group_is_refused_BY_NAME():
    """Fails if an unknown group silently returns [] — indistinguishable from a group with no
    modules."""
    with pytest.raises(KeyError) as e:
        bundling.observe(str(WORKSPACE), groups=["not-a-group"])
    assert "not-a-group" in str(e.value)


# ── the tekton answers without writing ───────────────────────────────────────────────────────
def test_a_NEED_that_ASKS_A_QUESTION_writes_nothing():
    """A tekton answering a question must not write as a side effect. `build_bundles.py` defaults to
    writing, with `--check` as the opt-out — the wrong way round for a capability, where the need is
    what asks.

    Fails if landing happens by default. Proven by mtimes rather than by the return value, so a
    handler that wrote and then reported `landed: []` is still caught.
    """
    before = {p: p.stat().st_mtime_ns for p in BUNDLES.glob("*.json")}
    got = bundling.bundle_condense_handler(str(WORKSPACE))({})
    after = {p: p.stat().st_mtime_ns for p in BUNDLES.glob("*.json")}
    assert before == after, "the tekton wrote to the shipped payloads while only being asked"
    assert got["landed"] == [] and got["landed_anything"] is False


def test_the_tekton_reports_the_shipped_payloads_as_CURRENT():
    """If the checked-in payloads are current, nothing should read as moved: the standing staleness
    gate, expressed as a need.

    Fails if a chorus module is edited without the bundle rebuilt — this goes red and names it.
    """
    got = bundling.bundle_condense_handler(str(WORKSPACE))({})
    if got["moved"]:
        produced = {b["group"]: b for b in
                    bundling.condense(bundling.observe(str(WORKSPACE), groups=got["moved"]))}
        pytest.fail(_stale_report(WORKSPACE, produced, _shipped(), got["moved"]))


def test_a_STALE_payload_names_the_bundle_its_module_and_the_rebuild_command():
    """A shipped payload behind its source, in a temp tree: the report names the group, the module,
    its source path and sha, and the command that rebuilds that group.

    Fails if a stale bundle reads only as a group name, leaving the reader to find what moved.
    """
    import shutil
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        root = pathlib.Path(d)
        seraph = root / "agience-chorus" / "src" / "agience_chorus" / "seraph"
        seraph.mkdir(parents=True)
        shutil.copy(SERAPH / "bundle_spec.json", seraph / "bundle_spec.json")
        shutil.copy(SERAPH / "bundling.py", seraph / "bundling.py")
        need = {"groups": ["bundling"]}
        bundling.bundle_condense_handler(str(root))(dict(need, land=True))
        with open(seraph / "bundling.py", "a", encoding="utf-8") as f:
            f.write("# behind the shipped payload\n")
        got = bundling.bundle_condense_handler(str(root))(need)
        assert got["moved"] == ["bundling"], got
        produced = {b["group"]: b for b in
                    bundling.condense(bundling.observe(str(root), groups=["bundling"]))}
        shipped = {"bundling": json.loads(
            (root / bundling.SHIPPED_DIR / "bundling.json").read_text(encoding="utf-8"))}
        msg = _stale_report(root, produced, shipped, got["moved"])
        rel = json.loads((seraph / "bundle_spec.json").read_text(encoding="utf-8"))
        rel = rel["bundling"]["modules"]["bundling"]
        for part in ("bundle bundling", "module bundling", rel, "uncommitted", REBUILD % "bundling"):
            assert part in msg, (part, msg)


def test_LANDING_is_explicit_and_writes_the_same_bytes():
    """The write path, exercised in a temp tree so nothing checked in is touched.

    Fails if `land` writes a payload that differs from what the same need reports — the file and the
    answer disagreeing about what was shipped.
    """
    import shutil
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        root = pathlib.Path(d)
        (root / "agience-chorus" / "src" / "agience_chorus" / "bundles").mkdir(parents=True)
        (root / "agience-chorus" / "src" / "agience_chorus" / "seraph").mkdir(parents=True)
        shutil.copy(
            WORKSPACE / "agience-chorus" / "src" / "agience_chorus" / "seraph" / "bundle_spec.json",
            root / "agience-chorus" / "src" / "agience_chorus" / "seraph" / "bundle_spec.json")
        # only the `bundling` group's source is needed for a one-group land, and it has to sit at
        # the path the spec declares — which is inside the package now.
        shutil.copy(SERAPH / "bundling.py",
                    root / "agience-chorus/src/agience_chorus/seraph/bundling.py")

        need = {"groups": ["bundling"], "land": True}
        got = bundling.bundle_condense_handler(str(root))(need)
        assert got["landed"] == ["bundling"], got
        landed = json.loads((root / "agience-chorus" / "src" / "agience_chorus" / "bundles" / "bundling.json")
                            .read_text(encoding="utf-8"))
        assert landed["sha256"] == got["groups"]["bundling"]["sha256"]
        assert landed == bundling.condense(bundling.observe(str(root), groups=["bundling"]))[0]

        # landing again must report nothing moved — the payload is now current
        again = bundling.bundle_condense_handler(str(root))(need)
        assert again["moved"] == [] and again["landed"] == []


# ── registration ─────────────────────────────────────────────────────────────────────────────
def test_both_capabilities_are_REGISTERED_with_offers_naming_their_noun():
    """A capability wired to nothing cannot be reached by any need. The offer is what a need matches
    on, so it must say which noun it is.

    Fails if the handlers are added and `_BUNDLING_OPS` is forgotten — they would work in-process and
    be unfindable by any need.
    """
    ops = dict(bundling._BUNDLING_OPS)
    assert set(ops) == {bundling.BUNDLE_OBSERVE_CAP, bundling.BUNDLE_CONDENSE_CAP}
    assert ops[bundling.BUNDLE_OBSERVE_CAP].startswith("ORGANON")
    assert ops[bundling.BUNDLE_CONDENSE_CAP].startswith("TEKTON")


def test_the_bundling_group_carries_ITSELF():
    """The bootstrap, asserted rather than assumed: the producer travels as a payload like every
    other group, so a node can receive the thing that makes payloads. There is no circularity — the
    authoring host builds from source, and a remote node that has no chorus source has nothing to
    bundle anyway.

    Fails if the group is declared and never built — seraph would boot with the tekton missing while
    the manifest claimed it.
    """
    shipped = _shipped()
    assert "bundling" in shipped, "the producer itself was never built"
    assert shipped["bundling"]["register_fns"] == ["register_bundling_operators"]
    assert "bundling" in shipped["bundling"]["modules"]
