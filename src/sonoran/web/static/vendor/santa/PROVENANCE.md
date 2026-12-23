# The Santa drawing and route

## The drawing

`sleigh-w.svg` is Santa in his sleigh, and it faces west. The live map
draws it for the Santa tracker (`santa.js`).

| Source | Commit | Licence |
|---|---|---|
| https://github.com/google/santa-tracker-web, `static/img/sleigh-archive/sleigh-w-santa.svg` and `sleigh-w-front.svg` | `ad1e37dc6b` (2026-12-21) | CC BY 4.0, https://creativecommons.org/licenses/by/4.0/ |

**Changed:** the two drawings are put together in one file, with Santa
behind the front of the sleigh. The shapes and the colours are the same.

The licence asks that the source is credited. The credit is here, in the
file itself, in `THIRD_PARTY_NOTICES.md`, and on the tracker's panel.
Google does not take part in this project.

## The route

`route.js` holds the stops of Google Santa Tracker, so that Santa is in
the same place on both maps.

| Source | Read on | SHA-256 of the source file |
|---|---|---|
| the route file that `https://santa-api.appspot.com/info` names, `santa.json`, last changed 2020-12-24 | 2026-12-23 | `562c3e93672b5f6a51e1696af0e78ed1dbbeaaa493c30d9d5bab55a04d6442a2` |

**Taken:** for each of the 420 stops the name, the region, the position
to 2 decimals, and the minutes from takeoff. **Not taken:** the photos,
the texts, the population and the number of presents.

**Licence:** Google states none for this file. It is not in the
`santa-tracker-web` repository, so that licence does not cover it. The
names, positions and times are facts, and a maintainer decided to use
them, with the credit on the panel. If Google asks, delete `route.js` or
set `SANTA_TRACKER_ENABLED=false`.

The times count from 10:00 UTC on December 24. Google gave a takeoff at
09:59:37 UTC for 2026.
