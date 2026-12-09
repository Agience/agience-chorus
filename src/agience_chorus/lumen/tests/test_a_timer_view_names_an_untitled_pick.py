"""A timer's view shows each pick by title, however the timer was made. Every pick is named as the
person sees it now: the view asks the host's `describe_items`, which reads in the person's own
session, and shows the id only for an artifact the person cannot read (BUG-009). A title the view
showed before is read again, so a renamed target shows its new title (B-5670)."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parents[1] / "ui" / "application" / "vnd.agience.timer+json"
VIEW = (HERE / "view.html").read_text(encoding="utf-8")


def _function(name: str) -> str:
    m = re.search(r"\n( *)(async )?function %s\(.*?\n\1\}" % name, VIEW, re.S)
    assert m, name
    return m.group(0)


def test_render_names_the_untitled_picks():
    render = _function("render")
    assert render.index("showPicks();") < render.index("nameAll();")
    assert "'describe_items'" in _function("nameAll")


RUN = """
let picks = %(picks)s, asked = null, shown = 0;
const showPicks = () => { shown += 1; };
const sendRpc = async (method, params) => {
  asked = { method, params };
  return { content: [{ type: 'text', text: JSON.stringify({ items: %(items)s }) }] };
};
%(fn)s
nameAll().then(() => console.log(JSON.stringify({ picks, asked, shown })));
"""


def _run(picks: dict, items: dict) -> dict:
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    src = RUN % {"picks": json.dumps(picks), "items": json.dumps(items), "fn": _function("nameAll")}
    out = subprocess.run([node, "-e", src], capture_output=True, text=True, timeout=60, check=True)
    return json.loads(out.stdout)


def test_an_untitled_target_shows_the_title_the_person_reads():
    got = _run({"target": {"id": "wf-1", "title": "wf-1"}, "inbox_to": {"id": "in-1", "title": "Inbox"}},
               {"wf-1": {"title": "Acceptance workflow", "content_type": "application/vnd.agience.transform+json"}})
    assert got["picks"]["target"]["title"] == "Acceptance workflow"
    assert got["picks"]["inbox_to"]["title"] == "Inbox"
    assert got["asked"] == {"method": "tools/call",
                            "params": {"name": "describe_items", "arguments": {"ids": ["wf-1", "in-1"]}}}
    assert got["shown"] == 1


def test_a_pick_the_person_cannot_read_stays_its_id():
    got = _run({"target": {"id": "wf-1", "title": "wf-1"}}, {})
    assert got["picks"]["target"]["title"] == "wf-1"


def test_a_titled_pick_is_read_again_so_a_rename_shows():
    got = _run({"target": {"id": "wf-1", "title": "Untitled Workflow"}},
               {"wf-1": {"title": "Morning check", "content_type": "application/vnd.agience.transform+json"}})
    assert got["picks"]["target"]["title"] == "Morning check"
    assert got["asked"]["params"]["arguments"] == {"ids": ["wf-1"]}
