"""Chorus's copy of ember's test doubles is complete, is the one every run imports, and is ember's file.

`src/tests/_doubles/_fakes.py` is ember's `tests/_fakes.py`, copied so that a chorus checkout with no
sibling repository collects and runs. A copy of a double that models another repository's API can
drift silently: the stale side keeps passing against a store shape that no longer exists. So the copy
is compared with ember's whenever an ember checkout is in reach, and a difference fails here. A change
to the doubles is made in ember and copied to this repo.
"""
from __future__ import annotations

import ast
from pathlib import Path

import pytest

_SRC = Path(__file__).resolve().parents[1]
_COPY = _SRC / "tests" / "_doubles" / "_fakes.py"


def _ember_doubles() -> Path | None:
    """Ember's `tests/_fakes.py`, in a workspace (a sibling of a parent) or in CI (`.siblings/`)."""
    for up in _SRC.parents:
        for cand in (up / "agience-ember" / "tests" / "_fakes.py",
                     up / ".siblings" / "agience-ember" / "tests" / "_fakes.py"):
            if cand.is_file():
                return cand
    return None


def _text(path: Path) -> str:
    return path.read_text(encoding="utf-8-sig").replace("\r\n", "\n")


def _imported_names() -> dict:
    """Every name a chorus module imports `from _fakes`, with the files that import it."""
    names: dict = {}
    for p in sorted(_SRC.rglob("*.py")):
        if p == _COPY:
            continue
        tree = ast.parse(p.read_text(encoding="utf-8-sig"), filename=str(p))
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module == "_fakes":
                for a in node.names:
                    names.setdefault(a.name, []).append(p.relative_to(_SRC).as_posix())
    return names


def _defined(path: Path) -> set:
    tree = ast.parse(path.read_text(encoding="utf-8-sig"), filename=str(path))
    return {n.name for n in tree.body if isinstance(n, (ast.ClassDef, ast.FunctionDef))}


def test_every_imported_double_is_in_chorus_copy():
    names = _imported_names()
    # Coverage before the verdict: a scan that found no importer would pass vacuously.
    assert {"_FakeStore", "_StubAnswerer", "_install_offline_wordnet"} <= set(names), sorted(names)
    missing = {n: f for n, f in names.items() if n not in _defined(_COPY)}
    assert not missing, "imported from `_fakes` but not defined in %s: %r" % (_COPY.name, missing)


def test_the_doubles_chorus_imports_are_its_own_copy():
    import _fakes
    assert Path(_fakes.__file__).resolve() == _COPY.resolve(), (
        "`_fakes` resolved to %s, not chorus's copy: a lone checkout would not import the file a "
        "workspace run tests" % _fakes.__file__)


def test_the_copy_is_ember_s_file():
    theirs = _ember_doubles()
    if theirs is None:
        pytest.skip("no agience-ember checkout in reach to compare the copy with")
    assert _text(_COPY) == _text(theirs), (
        "src/tests/_doubles/_fakes.py differs from agience-ember tests/_fakes.py. Make the change in "
        "ember and copy the file here; do not edit the copy.")


def test_the_comparison_sees_a_one_line_change(tmp_path):
    """The negative control: a copy that differs by one line does not compare equal."""
    changed = tmp_path / "_fakes.py"
    changed.write_text(_text(_COPY).replace("class _FakeStore", "class _FakeStoreX", 1),
                       encoding="utf-8")
    assert _text(changed) != _text(_COPY)
    assert "_FakeStore" not in _defined(changed)
