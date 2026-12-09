"""An account is a record Ophan reads from a provider: its view only shows it, and nothing in the app
fills or names one by hand. Made from the New menu it stays empty under the name "Untitled Account",
which a person cannot tell from real work, so the New menu does not offer it."""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parents[1] / "ui" / "application" / "vnd.agience.account+json"


def test_the_new_menu_does_not_offer_an_account():
    ui = json.loads((HERE / "type.json").read_text(encoding="utf-8"))["ui"]
    assert ui["creatable"] is False
    assert "edit" not in ui["states"]


def test_the_account_view_writes_nothing():
    view = (HERE / "view.html").read_text(encoding="utf-8")
    assert "update_artifact" not in view and "tools/call" not in view
