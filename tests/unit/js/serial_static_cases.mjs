/*
 * Does the USB schema work with string compilation switched off?
 *
 * Run by `tests/unit/test_usb_connect_csp.py` as
 * `node --disallow-code-generation-from-strings`, which refuses
 * `eval` and `new Function` the way the page's `script-src` does.
 *
 * "Connect a node by USB" failed on its first click with "Evaluating a
 * string as JavaScript violates the following Content Security Policy
 * directive". protobuf.js built the USB types with `Root.fromJSON`, and
 * its first `lookupType` compiles a constructor with `new Function`.
 *
 * Three things are checked, and each one is needed:
 *   1. CONTROL: string compilation really is off in this process.
 *   2. CONTROL: the old reflective path fails here. Without this, a
 *      process where nothing was refused would also pass step 3.
 *   3. The pre-compiled module decodes and re-encodes bytes the Python
 *      side encoded, and builds the admin envelope the write sends.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const STATIC = new URL('../../../src/sonoran/web/static/', import.meta.url);

let failed = 0;
const check = (ok, line) => {
  if (!ok) failed += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${line}`);
};

// 1. The policy is in force.
let refused = false;
try { Function('return 1')(); } catch (error) { refused = error instanceof EvalError; }
check(refused, `CONTROL: string compilation refused: ${refused}`);

// The runtime the page ships, on `window` as the page has it.
const protobuf = require(new URL('vendor/config-checker/js/vendor/protobuf.min.js', STATIC).pathname);
globalThis.window = { protobuf };

// 2. The old path must fail under the same policy.
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(readFileSync(new URL('meshtastic-serial-proto.js', STATIC), 'utf8'), sandbox);
let oldPath = 'did not fail';
try {
  protobuf.Root.fromJSON(sandbox.window.MeshtasticSerialProto).lookupType('meshtastic.ToRadio');
} catch (error) {
  oldPath = error.constructor.name;
}
check(oldPath === 'EvalError', `CONTROL: Root.fromJSON + lookupType under the policy: ${oldPath}`);

// 3. The module the page now imports.
const { meshtastic } = await import(new URL('meshtastic-serial-static.js', STATIC));
const { adminEnvelope } = await import(new URL('serial-write.js', STATIC));
const { FromRadio, ToRadio, AdminMessage } = meshtastic;

const vectors = readFileSync(process.env.SONORAN_VECTORS, 'utf8').trim().split('\n')
  .map((line) => line.split(': ').map((part) => part.trim()));
for (const [name, b64] of vectors) {
  const bytes = Buffer.from(b64, 'base64');
  const T = name === 'toradio' ? ToRadio : FromRadio;
  const object = T.toObject(T.decode(bytes), { longs: Number });
  const again = Buffer.from(T.encode(T.fromObject(object)).finish());
  check(again.equals(bytes), `${name.padEnd(9)} ${JSON.stringify(object)} byte-identical re-encode: ${again.equals(bytes)}`);
}

// The exact call the click handler makes.
const want = Buffer.from(ToRadio.encode(ToRadio.fromObject({ wantConfigId: 12345 })).finish());
const toradio = vectors.find(([name]) => name === 'toradio');
check(want.equals(Buffer.from(toradio[1], 'base64')), 'want_config_id encodes as Python does');

// The write path: an AdminMessage inside a MeshPacket inside a ToRadio.
const envelope = adminEnvelope({ beginEditSettings: true }, 0xA038F6BC, { AdminMessage, ToRadio });
const back = ToRadio.toObject(ToRadio.decode(envelope), { longs: Number });
const inner = AdminMessage.toObject(AdminMessage.decode(back.packet.decoded.payload));
check(back.packet.to === 0xA038F6BC && inner.beginEditSettings === true,
  `admin envelope round-trips: to=${back.packet.to} ${JSON.stringify(inner)}`);

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
