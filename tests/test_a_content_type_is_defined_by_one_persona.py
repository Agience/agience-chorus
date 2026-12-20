"""A content type is defined by one persona. Crystal keeps the first persona's definition of a type
and refuses the next, so two definitions make what a type means depend on which persona registered
first: its states, its workflow and its fields."""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

PERSONAS = Path(__file__).resolve().parents[1] / "src" / "agience_chorus"


def test_no_content_type_is_defined_by_two_personas():
    by_type = defaultdict(list)
    for path in sorted(PERSONAS.glob("*/ui/*/*/type.json")):
        ct = json.loads(path.read_text(encoding="utf-8-sig")).get("content_type") or "/".join(
            path.parts[-3:-1])
        by_type[ct].append(path.relative_to(PERSONAS).parts[0])
    twice = {ct: personas for ct, personas in by_type.items() if len(personas) > 1}
    assert not twice, twice
