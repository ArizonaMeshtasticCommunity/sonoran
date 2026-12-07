#!/usr/bin/env bash
# Compile the Meshtastic protobuf schema ahead of time.
#
# The config check page reads Android `.cfg` exports, which are protobuf.
# protobuf.js normally builds its decoders by compiling strings with
# `new Function`, and the dashboard forbids that: `script-src` carries no
# `unsafe-eval`, which is what stops a config someone hands us from
# becoming running code.
#
# This produces the same decoders ahead of time instead. The result calls
# `Function` nowhere, so `.cfg` files work with the policy left alone.
#
# It also compiles the USB schema (meshtastic-serial-static.js), for the
# same reason: the "Connect a node by USB" button failed with an
# unsafe-eval CSP error while it built its types reflectively.
#
# Run this again when the vendored config checker is updated and its
# protobuf descriptor changes. Nothing runs it automatically, and the
# result is committed.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
static="$here/src/sonoran/web/static"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# The generator must match the runtime we ship. protobuf.js 8 emits
# `reader.tag()`, which the vendored 7.6.3 runtime does not have, and a
# `.cfg` then fails with "reader.tag is not a function". Pin the line.
npm --prefix "$work" install --no-audit --no-fund --silent 'protobufjs-cli@^1'

runtime="$(grep -oE 'protobuf\.js v[0-9]+' "$static/vendor/config-checker/js/vendor/protobuf.min.js" | head -1 | grep -oE '[0-9]+$')"
generator="$(node -p "require('$work/node_modules/protobufjs/package.json').version.split('.')[0]")"
if [ "$runtime" != "$generator" ]; then
  echo "refusing: runtime is protobuf.js $runtime but the generator is $generator" >&2
  exit 1
fi

# compile DESCRIPTOR GLOBAL OUT ROOT [pbjs flags...]
#
# ROOT is the name the module registers under in `protobuf.roots`. The
# generated code finds its own nested types through that root, so two
# modules sharing one name would overwrite each other's types.
compile() {
  local descriptor="$1" global="$2" out="$3" root="$4"
  shift 4
  # The descriptor is a JavaScript object on a global, not a JSON file.
  node -e "
    global.window = {};
    require('$descriptor');
    require('fs').writeFileSync('$work/$root.json',
      JSON.stringify(global.window['$global'], null, 1));
  "
  "$work/node_modules/.bin/pbjs" \
    -t static-module -w es6 --no-delimited -r "$root" "$@" \
    -o "$work/$root.gen.js" "$work/$root.json"

  # The generated file imports the runtime by a bare name, which a
  # browser cannot resolve, and pbjs writes it as a namespace import.
  # Both are normalised to a default import of the local shim.
  sed -E 's|import (\* as )?\$protobuf from "protobufjs/minimal(\.js)?";|import $protobuf from "./protobuf-runtime.js";|' \
    "$work/$root.gen.js" > "$work/$root.js"

  if grep -q 'protobufjs/minimal' "$work/$root.js"; then
    echo "refusing to install $out: the runtime import was not rewritten" >&2
    exit 1
  fi
  if grep -qE 'new Function|Function\(' "$work/$root.js"; then
    echo "refusing to install $out: the generated module still compiles code" >&2
    exit 1
  fi
  cp "$work/$root.js" "$static/$out"
  echo "wrote $static/$out"
}

# The config file check. Only decoding is needed, so no converters.
compile "$static/vendor/config-checker/js/protobuf/meshtastic-proto.js" \
  MeshtasticProto meshtastic-static.js default --no-convert

# Reading and writing a node over USB. `meshtastic-serial-proto.js` is
# generated from the ingest's Python modules by
# tools/generate_serial_descriptor.py; run that first. The USB path calls
# `fromObject` and `toObject`, so the converters stay in.
compile "$static/meshtastic-serial-proto.js" \
  MeshtasticSerialProto meshtastic-serial-static.js serial \
  --no-comments --no-verify --no-typeurl
