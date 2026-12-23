"""The Santa tracker on the live map: for fun, and off until asked for.

What it must do, in the words of the maintainer who asked for it: "make
sure its a setting you enable", "once enabled you follow santa where he
is", "with an eta to az", and "an app level enable and disable in
settings".

So there are two switches. `SANTA_TRACKER_ENABLED` is the site owner's:
false takes every trace of it away. `santa` in the settings store is the
reader's: it is off until they turn it on.
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from sonoran.api.app import create_app
from sonoran.config import Settings

ROOT = Path(__file__).resolve().parents[2]
STATIC = ROOT / "src" / "sonoran" / "web" / "static"
CASES = ROOT / "tests" / "unit" / "js" / "santa_cases.mjs"


def _page_config(settings: Settings) -> dict[str, object]:
    html = TestClient(create_app(settings)).get("/").text
    found = re.search(r"window\.SONORAN = (\{.*?\});</script>", html, re.S)
    assert found, "the page carries no config"
    config = json.loads(found.group(1))
    assert isinstance(config, dict)
    return config


def test_the_cases_pass_under_node() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is not installed")
    done = subprocess.run(
        [node, str(CASES)], capture_output=True, text=True, check=False, timeout=60
    )
    assert done.returncode == 0, done.stdout + done.stderr


@pytest.mark.parametrize("enabled", [True, False])
def test_the_page_is_told_the_owners_choice(enabled: bool) -> None:
    config = _page_config(Settings(_env_file=None, santa_tracker_enabled=enabled))
    assert config["santa"] == {"enabled": enabled}


def test_the_environment_can_switch_it_off(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SANTA_TRACKER_ENABLED", "false")
    assert Settings(_env_file=None).santa_tracker_enabled is False


def test_a_reader_has_it_off_by_default() -> None:
    settings = (STATIC / "settings.js").read_text(encoding="utf-8")
    assert re.search(r"santa: \{ values: \['off', 'on'\], fallback: 'off' \}", settings)


def test_the_controls_start_hidden() -> None:
    """A site with it switched off must not show a control that does nothing."""
    html = (STATIC / "index.html").read_text(encoding="utf-8")
    button = re.search(r"<button[^>]*data-map-santa[^>]*>", html)
    panel = re.search(r"<div[^>]*data-santa-setting[^>]*>", html)
    assert button and " hidden" in button.group(0)
    assert "data-no-refresh" in button.group(0), "a press would also refetch the whole map"
    assert panel and " hidden" in panel.group(0)


def test_the_script_loads_before_the_page_that_uses_it() -> None:
    html = (STATIC / "index.html").read_text(encoding="utf-8")
    script = html.index('src="static/santa.js')
    assert html.index('src="static/vendor/santa/route.js') < script, "it would have no route"
    assert html.index('src="static/settings.js') < script < html.index('src="static/app.js')


def test_it_asks_no_other_site_for_anything() -> None:
    """No request, so no reader's address goes to anybody."""
    code = re.sub(r"/\*.*?\*/", "", (STATIC / "santa.js").read_text(encoding="utf-8"), flags=re.S)
    for word in ("fetch(", "XMLHttpRequest", "http://", "https://", "WebSocket"):
        assert word not in code, f"santa.js holds {word}"


def test_the_drawing_is_safe_and_is_credited() -> None:
    """CC BY asks for the credit, and an SVG file can hold a script."""
    drawing = STATIC / "vendor" / "santa" / "sleigh-w.svg"
    text = drawing.read_text(encoding="utf-8")
    assert "<script" not in text and "href" not in text and "Google Santa Tracker" in text
    assert drawing.stat().st_size < 10_000
    assert "CC BY 4.0" in drawing.with_name("PROVENANCE.md").read_text(encoding="utf-8")
    notices = (ROOT / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
    assert "vendor/santa/sleigh-w.svg" in notices
    assert "drawing (CC BY 4.0): Google" in (STATIC / "santa.js").read_text(encoding="utf-8")


def test_the_route_holds_places_and_times_and_nothing_else() -> None:
    """Google's file also has photos and texts. Those are not ours to copy."""
    route = STATIC / "vendor" / "santa" / "route.js"
    text = route.read_text(encoding="utf-8")
    assert route.stat().st_size < 30_000
    assert "http" not in text.split("*/", 1)[1]
    provenance = route.with_name("PROVENANCE.md").read_text(encoding="utf-8")
    assert "562c3e93672b5f6a" in provenance, "the source file is not named by its checksum"
