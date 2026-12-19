"""Clean the long name and short name that a node announces.

A node name comes from the mesh. Anybody who can publish to the broker
can send a node info packet with any name in it. The firmware limits a
real name: `User.long_name` holds 39 bytes and `User.short_name` holds
4 bytes (`mesh.options`, max_size 40 and 5, one byte for the NUL). On
2026-12-19 the main box held 4,796 nodes and none was over these
limits. A longer name did not come from a radio.

A forged name can do two things:

- It can look like the name of a different node. Zero-width
  characters, direction overrides and variation selectors are not
  visible. "Gateway" and "Gateway" followed by an invisible character
  look the same on the page.
- It can be very large. One emoji followed by about one million
  variation selectors is one visible character and 4 MB of text. Each
  page that shows the name must lay out all of it.

This module removes the invisible characters and cuts the name to the
firmware limit. One exception keeps real emoji: U+FE0F (show as emoji)
stays after a symbol, and U+200D (zero-width joiner) stays between two
symbols. On 2026-12-19 the main box held 36 names that use them, for
example a family emoji or a red heart.

It is a pure function. It has no database and no network dependency,
like the rest of `sonoran.decode`.
"""

import re
import unicodedata

# The firmware limits, in UTF-8 bytes, without the NUL.
LONG_NAME_BYTES = 39
SHORT_NAME_BYTES = 4

# Characters that are always removed:
# - C0 and C1 control characters. A name has no line breaks.
# - The soft hyphen, the Arabic letter mark, the Hangul fillers and the
#   Mongolian vowel separator and free variation selectors.
# - Zero-width characters, direction marks, overrides and isolates,
#   invisible operators, the byte order mark and the interlinear marks.
# - Variation selectors 1 to 14 and 17 to 256. They are not emoji
#   selectors. Bad Apple in an emoji hides a whole program in them.
# - Tag characters (U+E0000 to U+E007F).
# U+200D and U+FE0F are not in this list. `_keep_emoji_marks` decides.
_ALWAYS = re.compile(
    "[\x00-\x1f\x7f-\x9f\u00ad\u061c\u115f\u1160\u180b-\u180f"
    "\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f"
    "\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff9-\ufffb"
    "\U000e0000-\U000e007f\U000e0100-\U000e01ef]"
)

ZWJ = "\u200d"
EMOJI_VS = "\ufe0f"
# U+20E3 makes a keycap from the character before it: 1, #, or *.
KEYCAP = "\u20e3"


KEYCAP_BASES = "0123456789#*"


def _is_emoji(ch: str) -> bool:
    """Return True for a symbol or a skin tone, which an emoji mark can follow.

    A letter, a digit and a sign such as "+" are not in this set. U+FE0F
    after one of them draws nothing, so it could make two names that
    look the same.
    """
    return bool(ch) and (unicodedata.category(ch) == "So" or 0x1F3FB <= ord(ch) <= 0x1F3FF)


def _keep_emoji_marks(text: str) -> str:
    """Keep U+FE0F and U+200D only where an emoji uses them.

    U+FE0F stays directly after a symbol, or between a keycap base
    (0 to 9, # or *) and U+20E3. U+200D stays after a symbol (or a
    symbol and its U+FE0F), and only when a symbol comes next. Each
    other U+FE0F or U+200D is removed. A run of them is never kept, so
    they cannot carry hidden data and cannot change how a name looks.
    """
    out: list[str] = []
    for index, ch in enumerate(text):
        previous = out[-1] if out else ""
        following = text[index + 1] if index + 1 < len(text) else ""
        if ch == EMOJI_VS:
            keycap = previous != "" and previous in KEYCAP_BASES and following == KEYCAP
            if keycap or _is_emoji(previous):
                out.append(ch)
            continue
        if ch == ZWJ:
            base = out[-2] if previous == EMOJI_VS and len(out) > 1 else previous
            if _is_emoji(base) and _is_emoji(following):
                out.append(ch)
            continue
        out.append(ch)
    return "".join(out)


def _cut_to_bytes(text: str, limit: int) -> str:
    """Return the longest start of `text` that fits in `limit` UTF-8 bytes.

    The cut is on a character boundary. A joiner, a selector or a keycap
    mark left at the end has nothing to join or mark, so it is removed.
    """
    encoded = text.encode("utf-8")
    if len(encoded) <= limit:
        return text
    cut = encoded[:limit].decode("utf-8", errors="ignore")
    return cut.rstrip(ZWJ + EMOJI_VS + KEYCAP)


def clean_node_name(value: str | None, limit: int) -> str | None:
    """Return a node name without invisible characters, cut to `limit` bytes.

    Spaces at the start and at the end are removed. A name with nothing
    left is None, the same as a node that sent no name.
    """
    if not value:
        return None
    text = _keep_emoji_marks(_ALWAYS.sub("", value))
    text = _cut_to_bytes(text.strip(), limit).strip()
    return text or None


def clean_long_name(value: str | None) -> str | None:
    """Return a long name that fits the firmware limit, or None."""
    return clean_node_name(value, LONG_NAME_BYTES)


def clean_short_name(value: str | None) -> str | None:
    """Return a short name that fits the firmware limit, or None."""
    return clean_node_name(value, SHORT_NAME_BYTES)
