"""Chorus-wide pytest fixtures.

Persona tools sign outbound JWTs via ``origin.service_identity.sign_service_jwt``.
That module raises if no service identity has been loaded — normally the
chorus host's lifespan calls ``init_service_identity("chorus")`` after the
init container has written ``chorus.private.pem`` and the authority manifest.

Tests don't run the lifespan, so we materialize a throwaway chorus keypair
+ minimal authority manifest in a tmp dir and initialize service identity
once for the whole test session. Cleanup restores the original KEYS_DIR so
later test files (e.g. mantle's authority-content tests) don't see chorus's
fake manifest.
"""
from __future__ import annotations

# ── the operator payloads ───────────────────────────────────────────────────────────────────────
#
# `prism.runner` resolves an operator group to a sha-verified payload, and there is no in-package
# copy to fall back to: a second copy of a content-addressed payload can drift from the one the mesh
# carries, and the sha gate would then verify the wrong bytes faithfully. Without them, several
# modules here fail at IMPORT with `UnknownBundleGroupError`.
#
# They are THIS repository's own — chorus builds them from chorus source — so there is nothing to
# find and nothing to configure. Set before any test module imports, and `setdefault` so a caller
# who names a different root still wins.
import os as _os
from pathlib import Path as _Path

_os.environ.setdefault(
    "AGIENCE_BUNDLE_ROOT",
    str(_Path(__file__).resolve().parent / "agience_chorus" / "bundles"))

# This test process's observer identity. Mantle's sqlite store REFUSES to open without one, and it
# is right to: `(_origin, _seq)` is the store's only version identity, so a node that generated an
# id per boot would fork its own proper time and leave peers with two permanently-unordered event
# streams. A test process has no proper time to fork — each store fixture writes into its own
# `tmp_path` lattice and discards it — but it does need the id to be STABLE within a run, which a
# literal gives exactly.
#
# Here rather than in the four fixtures that open a store, so the fifth one written does not
# rediscover this. `setdefault`, so a developer machine that pins a real node id still wins and
# nothing about a deployment changes: only a process that named none gets this.
_os.environ.setdefault("EMBER_NODE_ID", "chorus-test")

# ── ember's shared test doubles ─────────────────────────────────────────────────────────────────
#
# The tests that exercise chorus's operators THROUGH ember's runner live here, because that is where
# the payloads are. They use ember's `_FakeStore` — a double for mantle's store, ~160 lines with
# `_FakeArtifacts` and `_FakeGraph` behind it.
#
# Chorus carries its own copy, `src/tests/_doubles/_fakes.py`, so a chorus checkout collects and runs
# with no sibling repository beside it. The copy is ember's `tests/_fakes.py` byte for byte:
# `src/tests/test_the_doubles_match_ember.py` fails whenever an ember checkout is in reach and the
# two differ, so a change to the doubles is made in ember and copied here. Every run, lone or in a
# workspace, imports this one file.
import sys as _sys

_doubles = str(_Path(__file__).resolve().parent / "tests" / "_doubles")
if _doubles not in _sys.path:
    _sys.path.append(_doubles)   # append: chorus's own helpers win on a name clash
del _os, _Path, _sys, _doubles



# The fixture body lives in `_chorus_identity.py` so it has one home and can be registered by more
# than one conftest.
from agience_chorus._chorus_identity import _chorus_test_identity  # noqa: F401  (registers the fixture here)
from agience_chorus.tests._origin_for_tests import origin_issuer  # noqa: F401,E402  (Origin's issuers, review 21)

# ── this test process is the host, and says so ──────────────────────────────────────────────────
# Persona modules declare `ember.{ontology.match, ontology.activation, signal.projection,
# runtime.delegate}` by name through `_host_seams.seam(...)` rather than importing them directly.
# Which module fills a seam is the host's answer; in a live deployment the host is the ember
# runner, whose `ember/__init__.py` binds all four.
#
# A test process has no runner, so without this import the seams are unfilled and every persona
# path that measures takes its honest refusal — leaving the suite green against degraded behaviour
# rather than against the behaviour it is meant to pin. Importing ember here does exactly what
# booting a runner does (registration is four dotted strings; nothing is loaded until a seam is
# actually reached) and nothing more.
#
# This import belongs in conftest, not in `src/`: a conftest is test scaffolding, and standing in
# for the host is what scaffolding is for. `test_chorus_does_not_import_ember.py` and
# `test_persona_bundle_conversion_status.py` both fail on a `register_seam` call in shipped code,
# so the seam fill happens here instead.
import ember  # noqa: F401,E402  — binds ember's host seams; see `ember/runtime/seams.py`


# ── the store and the node key this suite runs against ──────────────────────────────────────────
#
# Both are the suite's own, made fresh for the session; neither is read from the machine running it.
#
# The store: `crystal.ontology.driver` resolves the host's DEFAULT store (`ember.mantle_api.
# open_own_store`) on any ontology read made without `store=`, and `ontology.activation`,
# `match.fired_field` and the recognition probes all make such reads. Left to the environment, that
# default is `~/genesis-shard`: on a developer machine the developer's own WordNet-bearing shard,
# which makes the geometric tests pass by reading it, and on a clean runner a keys folder that does
# not exist, which fails them. A fresh empty shard under the session's temp folder is the same
# answer everywhere. Tests that need WordNet's geometry install it from nltk (`test_match.wn_ready`,
# ember's `_install_offline_wordnet`), and an installed index answers wherever no store is named.
# Set unconditionally, as ember's own suite does: inheriting a real `EMBER_STORE_KEYS_DIR` would
# point a writing test at a real `content.key`. Session-scoped, so a test's own `monkeypatch`
# still wins. `EMBER_SQLITE_CREATE` is safe only because the folder is a fresh temp one.
#
# The node key: the lexical index blinds every term with a keyed token (`corpus_fts._token`), whose
# key is the node's data key. With none loaded, `_ensure_node_key` reads `KEYS_DIR/encryption.key`,
# which defaults to `/data/keys`, a real node's key folder. The session's key is a generated one; it
# is also written into the session's `KEYS_DIR` (set by `_chorus_test_identity`), so a child
# interpreter a test starts loads this key and no other.
import pytest as _pytest  # noqa: E402


@_pytest.fixture(autouse=True, scope="session")
def _suite_store_environment(tmp_path_factory):
    mp = _pytest.MonkeyPatch()
    root = tmp_path_factory.mktemp("suite-shard")
    keys = root / "keys"
    keys.mkdir()
    mp.setenv("EMBER_STORE_KEYS_DIR", str(keys))
    mp.setenv("EMBER_SQLITE_DIR", str(root))
    # `EMBER_SQLITE_DB` is left unset: the store reads it as a file name in the folder (default
    # `lattice.db`), `astra.reading.read_basis` as a whole path, so any value set here would send
    # one of them to a file the other never writes.
    mp.delenv("EMBER_SQLITE_DB", raising=False)
    mp.setenv("EMBER_SQLITE_CREATE", "1")
    from crystal.ontology import driver as _driver
    _driver.bind(None)                 # drop a default handle resolved before the floor was set
    yield
    mp.undo()


@_pytest.fixture(autouse=True, scope="session")
def _suite_node_key(_chorus_test_identity):
    from cryptography.fernet import Fernet
    import prism.trust.key_manager as _km
    key = Fernet.generate_key().decode()
    (_chorus_test_identity / "encryption.key").write_text(key, encoding="utf-8")
    prior = _km._encryption_key
    _km._encryption_key = key
    yield
    _km._encryption_key = prior
