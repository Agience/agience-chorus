"""A person sets a timer to run on changes in a collection from the timer's view: Runs offers
"When something changes in a collection", the collection is chosen with the app's picker and shown
by its title, read on each open, and the changes are named in words (added, changed, removed). The view writes the
timer's `on` in place of its `schedule`, which is what Lumen fires on (`timers.check_on`), and
reads it back the same way.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from agience_chorus.lumen import timers

HERE = Path(__file__).resolve().parents[1] / "ui" / "application" / "vnd.agience.timer+json"
VIEW = (HERE / "view.html").read_text(encoding="utf-8")
TYPE = json.loads((HERE / "type.json").read_text(encoding="utf-8"))


def _function(name: str) -> str:
    m = re.search(r"\n( *)(async )?function %s\(.*?\n\1\}" % name, VIEW, re.S)
    assert m, name
    return m.group(0)


def test_runs_offers_a_change_in_a_collection_named_in_words():
    assert '<option value="on">When something changes in a collection</option>' in VIEW
    block = re.search(r'<div data-kind="on">.*?</div>\s*</div>', VIEW, re.S).group(0)
    assert 'data-choose="on_container"' in block
    for event, word in (("artifact.created", "added"), ("artifact.updated", "changed"),
                        ("artifact.deleted", "removed")):
        assert re.search(r'data-event="%s"> %s</label>' % (re.escape(event), word), block), word
    assert set(re.findall(r'data-event="([^"]+)"', VIEW)) == set(timers.TRIGGER_EVENTS)


def test_the_type_declares_on():
    on = TYPE["context_schema"]["timer"]["properties"]["on"]
    assert on["properties"]["container_id"]["editor"] == "link"
    assert set(on["properties"]["event_names"]["items"]["enum"]) == set(timers.TRIGGER_EVENTS)


# A stand-in DOM: elements by id, the event checkboxes, and the form's other inputs.
RUN = """
const els = {};
const el = (id, value) => (els[id] = els[id] || { id, value: value ?? '', checked: false,
  textContent: '', className: '', classList: { toggle() {} }, dataset: {} });
const boxes = ['artifact.created', 'artifact.updated', 'artifact.deleted']
  .map(e => ({ dataset: { event: e }, checked: false }));
const document = {
  getElementById: (id) => el(id),
  querySelectorAll: (sel) => sel === '[data-event]' ? boxes : [],
};
let ctx = %(ctx)s, picks = %(picks)s;
const utcToLocalTime = (v) => v || '', atToPicker = (v) => v || '', localTimeToUtc = (v) => v,
      pickerToAt = (v) => v, localText = (v) => v || '-', showScheduleInput = () => {},
      showPicks = () => {}, nameUntitled = () => {}, nameAll = () => {}, armed = () => false,
      showWhat = () => {};
%(pickedFrom)s
%(render)s
%(readForm)s
const step = %(step)s;
step();
console.log(JSON.stringify({ timer: readForm(), kind: el('scheduleKind').value,
  boxes: boxes.filter(b => b.checked).map(b => b.dataset.event), picks }));
"""


def _run(ctx: dict, picks: dict, step: str = "() => render()") -> dict:
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    src = RUN % {"ctx": json.dumps(ctx), "picks": json.dumps(picks), "step": step,
                 "pickedFrom": _function("pickedFrom"), "render": _function("render"),
                 "readForm": _function("readForm")}
    out = subprocess.run([node, "-e", src], capture_output=True, text=True, timeout=60, check=True)
    return json.loads(out.stdout)


def test_a_change_trigger_is_written_in_place_of_the_schedule():
    ctx = {"timer": {"schedule": {"every_minutes": 15}, "target": {"artifact_id": "wf-1"}}}
    got = _run(ctx, {"target": {"id": "wf-1", "title": "Workflow"}}, step="""() => {
      document.getElementById('scheduleKind').value = 'on';
      picks.on_container = { id: 'col-1', title: 'Leads' };
      boxes[0].checked = true; boxes[1].checked = true;
    }""")
    timer = got["timer"]
    assert "schedule" not in timer
    assert timer["on"] == {"container_id": "col-1", "event_names": ["artifact.created", "artifact.updated"]}
    assert "titles" not in timer, "a timer keeps no copy of a title"
    assert timers.check_when(timer) == ("on", timer["on"])


def test_a_change_trigger_reads_back_and_keeps_its_filters():
    on = {"container_id": "col-1", "event_names": ["artifact.deleted"],
          "content_types": ["application/vnd.agience.person+json"]}
    ctx = {"timer": {"on": on, "target": {"artifact_id": "wf-1"}}}
    got = _run(ctx, {})
    assert got["kind"] == "on"
    assert got["boxes"] == ["artifact.deleted"]
    assert got["picks"]["on_container"]["id"] == "col-1"
    assert got["timer"]["on"] == on and "schedule" not in got["timer"]


def test_a_schedule_chosen_again_drops_the_change_trigger():
    ctx = {"timer": {"on": {"container_id": "col-1", "event_names": ["artifact.created"]},
                     "target": {"artifact_id": "wf-1"}}}
    got = _run(ctx, {}, step="""() => {
      render();
      document.getElementById('scheduleKind').value = 'every_minutes';
      document.getElementById('scheduleMinutes').value = '30';
    }""")
    assert got["timer"]["schedule"] == {"every_minutes": 30}
    assert "on" not in got["timer"]
    assert timers.check_when(got["timer"])[0] == "schedule"


def test_arming_asks_for_the_collection_and_a_change():
    arm = VIEW[VIEW.index("window.handleArm"):VIEW.index("window.handleDisarm")]
    assert "Choose the collection whose changes run it." in arm
    assert "Choose at least one change" in arm
