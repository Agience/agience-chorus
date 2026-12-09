"""B-5834: the chat view's send button was an unnamed icon, and a running turn had no way to stop. The button is
named Send, a running turn shows Stop in its place, and Stop ends the wait: the question stays, and the answer of
the stopped turn is dropped when it arrives."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parents[1] / "ui" / "application" / "vnd.agience.chat+json"
VIEW = (HERE / "view.html").read_text(encoding="utf-8")


def _function(name: str) -> str:
    m = re.search(r"\n( *)(async )?function %s\(.*?\n\1\}" % name, VIEW, re.S)
    assert m, name
    return m.group(0)


def test_send_is_named_and_a_running_turn_shows_stop():
    render = _function("render")
    assert 'aria-label="Send"' in render and 'onclick="handleSend()"' in render
    assert 'aria-label="Stop"' in render and 'onclick="stopTurn()"' in render
    assert render.index("_loading") < render.index('aria-label="Stop"'), "Stop shows while a turn runs"
    assert 'class="send-btn" disabled aria-label="Send"' in VIEW, "the button before the first render is named too"


RUN = """
let _messages = [{ role: 'user', content: 'what changed?' }], _loading = false, _error = null;
let _streamingContent = '', _streamingStatus = '', _turn = 0, renders = 0, persisted = 0;
const render = () => { renders += 1; };
const scrollToBottom = () => {};
const persistMessages = async () => { persisted += 1; };
const ctx = () => ({});
const _hostCtx = {};
let answer;
const sendRpc = () => new Promise((resolve) => { answer = resolve; });
%(send)s
%(stop)s
(async () => {
  const running = sendTurn(_messages);
  const during = _loading;
  stopTurn();
  const stopped = _loading;
  answer({ content: [{ type: 'text', text: JSON.stringify({ answer: 'late' }) }] });
  await running;
  console.log(JSON.stringify({ during, stopped, after: _loading, messages: _messages.length, persisted, error: _error }));
})();
"""


@pytest.mark.skipif(shutil.which("node") is None, reason="needs node")
def test_stop_ends_the_wait_and_drops_the_late_answer():
    src = RUN % {"send": _function("sendTurn"), "stop": _function("stopTurn")}
    out = subprocess.run(["node", "-e", src], capture_output=True, text=True, timeout=60, check=True).stdout
    got = json.loads(out.strip().splitlines()[-1])
    assert got == {"during": True, "stopped": False, "after": False, "messages": 1, "persisted": 0, "error": None}
