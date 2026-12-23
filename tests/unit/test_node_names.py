"""A node name from the mesh is cleaned before it is stored.

Anybody who can publish to the broker can send a node info packet with
any name in it. These pin what `clean_long_name` and `clean_short_name`
remove: invisible characters that make one name look like another, and
the length past the firmware limit. Real emoji stay as they are.
"""

import pytest

from sonoran.decode.node_names import (
    LONG_NAME_BYTES,
    SHORT_NAME_BYTES,
    clean_long_name,
    clean_short_name,
)
from sonoran.decode.payloads import decode_payload
from sonoran.decode.stored import stored_payload
from sonoran.meshtastic import mesh_pb2, mqtt_pb2, portnums_pb2


@pytest.mark.parametrize(
    "forged",
    [
        "Gateway\u200b",  # zero-width space
        "Gate\u200cway",  # zero-width non-joiner
        "Gateway\u200d",  # a joiner with no emoji
        "\u202eGateway",  # right-to-left override
        "Gate\u2066way\u2069",  # direction isolate
        "Gateway\ufeff",  # byte order mark
        "Gate\u00adway",  # soft hyphen
        "Gateway\ufe0f",  # emoji selector after a letter
        "Gateway\ufe00",  # variation selector 1
        "Gateway\U000e0100",  # variation selector 17
        "Gateway\U000e0041",  # tag character
        "Gateway\u180b",  # Mongolian free variation selector
        "Gate\x07way",  # bell
        "\x9bGateway",  # C1 control
        "  Gateway  ",
    ],
)
def test_a_forged_look_alike_becomes_the_real_name(forged: str) -> None:
    assert clean_long_name(forged) == "Gateway"


def test_an_ansi_escape_loses_its_escape_byte() -> None:
    # The text after ESC is visible and stays. Without ESC a terminal
    # does not act on it.
    assert clean_long_name("Gate\x07way\x1b[31m") == "Gateway[31m"


def test_bad_apple_in_an_emoji_is_one_apple() -> None:
    """The kevinlinxc/badapple-in-an-emoji trick: a program in selectors."""
    payload = bytes(range(256)) * 4096
    hidden = "".join(chr(0xFE00 + b) if b < 16 else chr(0xE0100 + b - 16) for b in payload)
    # One U+FE0F after the apple is how an emoji is written, so one stays.
    # The other 1,048,575 selectors, and the program in them, are gone.
    assert clean_long_name("\U0001f34e" + hidden) == "\U0001f34e\ufe0f"
    assert clean_short_name("\U0001f34e" + hidden) == "\U0001f34e"


def test_a_long_name_is_cut_to_the_firmware_limit() -> None:
    cleaned = clean_long_name("x" * 100_000)
    assert cleaned == "x" * LONG_NAME_BYTES


def test_a_short_name_is_cut_to_the_firmware_limit() -> None:
    assert clean_short_name("ABCDEFG") == "ABCD"
    assert SHORT_NAME_BYTES == 4


def test_the_cut_never_splits_a_character() -> None:
    # 13 three-byte characters are 39 bytes. A 14th does not fit.
    assert clean_long_name("\u00e9" * 30) == "\u00e9" * 19
    assert clean_long_name("\u4e2d" * 20) == "\u4e2d" * 13
    assert clean_short_name("A\U0001f34e") == "A"


@pytest.mark.parametrize(
    "real",
    [
        "The Compound 01",
        "Caf\u00e9 Node",
        "\u2764\ufe0f Mesa",  # red heart
        "\U0001f468\u200d\U0001f469\u200d\U0001f467",  # family
        "\U0001f3f3\ufe0f\u200d\U0001f308",  # rainbow flag
        "\U0001f469\U0001f3fd\u200d\U0001f4bb",  # woman technologist, skin tone
        "\U0001f3c3\u200d\u2640\ufe0f",  # woman running
        "1\ufe0f\u20e3 One",  # keycap
        "\U0001f4e1",  # satellite antenna, a common short name
        "N7ABC Base",
    ],
)
def test_a_real_name_is_kept_as_it_is(real: str) -> None:
    assert clean_long_name(real) == real


def test_an_emoji_short_name_is_kept() -> None:
    assert clean_short_name("\U0001f4e1") == "\U0001f4e1"


def test_a_run_of_emoji_marks_keeps_one() -> None:
    assert clean_long_name("\u2764" + "\ufe0f" * 1000) == "\u2764\ufe0f"
    assert clean_long_name("\U0001f468" + "\u200d" * 1000 + "\U0001f469") == (
        "\U0001f468\u200d\U0001f469"
    )


def test_a_selector_after_a_digit_is_kept_only_in_a_keycap() -> None:
    assert clean_long_name("Node1\ufe0f") == "Node1"
    assert clean_long_name("A+\ufe0fB") == "A+B"


def test_a_cut_does_not_leave_a_dangling_joiner() -> None:
    name = "x" * 34 + "\U0001f468\u200d\U0001f469"  # 34 + 4 + 3 + 4 bytes
    assert clean_long_name(name) == "x" * 34 + "\U0001f468"


@pytest.mark.parametrize("empty", [None, "", "   ", "\u200b\u200b", "\ufe0f", "\x00"])
def test_nothing_left_is_no_name(empty: str | None) -> None:
    assert clean_long_name(empty) is None
    assert clean_short_name(empty) is None


def test_the_packet_page_gets_the_same_clean_node_info_names() -> None:
    user = mesh_pb2.User(  # type: ignore[attr-defined]
        id="!a35c3cdc",
        long_name="Gateway" + "\ufe0f" * 500,
        short_name="\u200b\u200b",
    )
    kept = stored_payload(
        decode_payload(portnums_pb2.NODEINFO_APP, user.SerializeToString())  # type: ignore[attr-defined]
    )
    assert kept is not None
    assert kept["long_name"] == "Gateway"
    assert "short_name" not in kept


def test_the_packet_page_gets_clean_map_report_names() -> None:
    report = mqtt_pb2.MapReport(  # type: ignore[attr-defined]
        long_name="\u202eGateway" + "x" * 200, short_name="GW\u200bXYZ"
    )
    kept = stored_payload(
        decode_payload(portnums_pb2.MAP_REPORT_APP, report.SerializeToString())  # type: ignore[attr-defined]
    )
    assert kept is not None
    assert kept["long_name"] == ("Gateway" + "x" * 200)[:LONG_NAME_BYTES]
    assert kept["short_name"] == "GWXY"
