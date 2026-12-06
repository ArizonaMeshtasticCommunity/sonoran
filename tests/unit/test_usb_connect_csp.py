"""The "Connect a node by USB" button works under the page's own CSP.

The button failed on its first click with:

    Evaluating a string as JavaScript violates the following Content
    Security Policy directive because 'unsafe-eval' is not an allowed
    source of script: script-src 'self' 'nonce-...' 'wasm-unsafe-eval'

`config-check.js` built the USB types with
`protobuf.Root.fromJSON(window.MeshtasticSerialProto)`. That looks
reflective, and the descriptor's own header said "Nothing here calls
`Function`". But protobuf.js compiles each type's constructor with
`new Function` on the first `lookupType`, and the policy refuses it.

The policy is right and stays as it is. The USB schema is now compiled
ahead of time into `meshtastic-serial-static.js`, like the upload
schema already was.

The node half runs with `--disallow-code-generation-from-strings`, which
refuses `eval` and `new Function` the way the page does. The browser
half, against the real served CSP, is the "Connect a node by USB"
journey in `tools/dev/e2e.js`.
"""

import os
import re
import shutil
import subprocess
from pathlib import Path

from tests.unit.test_serial_descriptor import _vectors

ROOT = Path(__file__).resolve().parents[2]
STATIC = ROOT / "src" / "sonoran" / "web" / "static"
CASES = ROOT / "tests" / "unit" / "js" / "serial_static_cases.mjs"
CONFIG_CHECK = (STATIC / "config-check.js").read_text(encoding="utf-8")


def test_the_usb_schema_works_with_string_compilation_refused(tmp_path: Path) -> None:
    node = shutil.which("node")
    assert node, "node is not on PATH, so the USB schema went unchecked"
    done = subprocess.run(
        [node, "--disallow-code-generation-from-strings", str(CASES)],
        capture_output=True,
        text=True,
        timeout=120,
        cwd=ROOT,
        env={**os.environ, "SONORAN_VECTORS": str(_vectors(tmp_path))},
    )
    assert done.returncode == 0, done.stdout[-3000:] + done.stderr[-2000:]
    # The controls: the policy was in force, and the old path fails under it.
    assert "string compilation refused: true" in done.stdout
    assert "Root.fromJSON + lookupType under the policy: EvalError" in done.stdout
    assert "all passed" in done.stdout


def test_the_usb_path_builds_no_types_at_run_time() -> None:
    start = CONFIG_CHECK.index("function serialSchema(")
    body = CONFIG_CHECK[start : CONFIG_CHECK.index("\n}\n", start)]
    assert "import('./meshtastic-serial-static.js')" in body
    assert "fromJSON" not in body
    assert "lookupType" not in body
    # And nowhere else in the module reaches for the descriptor.
    assert "window.MeshtasticSerialProto)" not in CONFIG_CHECK
    assert not re.search(r"root\.lookupType\(", CONFIG_CHECK)


def test_the_usb_schema_is_loaded_on_the_click_not_with_the_page() -> None:
    """1.4 MB before compression, and most visitors never plug in a node."""
    assert not re.search(r"^import .*meshtastic-serial-static", CONFIG_CHECK, re.M)


def test_the_compiled_module_calls_function_nowhere() -> None:
    body = (STATIC / "meshtastic-serial-static.js").read_text(encoding="utf-8")
    assert not re.search(r"new Function|\bFunction\(|\beval\(", body)
    # Its own root, so it cannot replace the upload path's types.
    assert '$protobuf.roots["serial"]' in body
