"""The AZ community MQTT login on the Config check page.

Upstream's config checker compares the MQTT username and password by
SHA-256, and ships both hashes as `null`. So `sha256(x) == null` was
always false, and every node was told "Password does not match AZ
community credentials", with the right login too.

Sonoran fills the two hashes in from its own `mqtt-community.js`. The
vendored copy is not edited (its PROVENANCE.md: "Nothing here is
edited"). The real login is never written in this repository. Only its
hashes ship, and the cases prove the wiring with values of their own.
"""

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
STATIC = ROOT / "src" / "sonoran" / "web" / "static"
CASES = ROOT / "tests" / "unit" / "js" / "mqtt_community_cases.mjs"
VENDOR_CONSTANTS = STATIC / "vendor" / "config-checker" / "js" / "constants.js"


def test_the_checker_passes_the_community_login() -> None:
    node = shutil.which("node")
    if node is None:
        pytest.fail("node is needed to run the config checker")
    run = subprocess.run(
        [node, str(CASES), str(ROOT)], capture_output=True, text=True, timeout=60, check=False
    )
    assert run.returncode == 0, run.stdout + run.stderr


def test_the_config_check_page_loads_the_login() -> None:
    page = (STATIC / "config-check.js").read_text(encoding="utf-8")
    assert "import './mqtt-community.js';" in page


def test_the_vendored_checker_is_not_edited() -> None:
    constants = VENDOR_CONSTANTS.read_text(encoding="utf-8")
    assert "usernameHash: null," in constants
    assert "passwordHash: null," in constants
