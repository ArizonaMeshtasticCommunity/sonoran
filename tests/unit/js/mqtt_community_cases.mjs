/*
 * The AZ community MQTT login on the Config check page.
 *
 * Upstream's checker compares the username and password by SHA-256,
 * but ships both hashes as `null`, so every node got "Password does
 * not match AZ community credentials", the right login included.
 * `mqtt-community.js` fills the two hashes in from Sonoran's side.
 *
 * The real login is not written here: this repository is public, and
 * the hashes are the only form of it that ships. These cases prove the
 * wiring with values of their own.
 */
const base = process.argv[2];
const static_ = `${base}/src/sonoran/web/static`;
const community = await import(`${static_}/mqtt-community.js`);
const { MQTT_RECOMMENDATIONS } = await import(`${static_}/vendor/config-checker/js/constants.js`);
const { sha256Hex } = await import(`${static_}/vendor/config-checker/js/sha256.js`);
const { ConfigFixer } = await import(`${static_}/vendor/config-checker/js/fixer.js`);
const { ConfigChecker } = await import(`${static_}/vendor/config-checker/js/checker.js`);

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failed += 1;
}

const HEX = /^[0-9a-f]{64}$/;
check('the username hash is set, and is a SHA-256',
  HEX.test(MQTT_RECOMMENDATIONS.usernameHash || ''), String(MQTT_RECOMMENDATIONS.usernameHash));
check('the password hash is set, and is a SHA-256',
  HEX.test(MQTT_RECOMMENDATIONS.passwordHash || ''), String(MQTT_RECOMMENDATIONS.passwordHash));
check('the checker reads the values this module exports',
  MQTT_RECOMMENDATIONS.usernameHash === community.COMMUNITY_USERNAME_HASH
  && MQTT_RECOMMENDATIONS.passwordHash === community.COMMUNITY_PASSWORD_HASH);

function mqttChecks(username, password) {
  const config = ConfigFixer.buildNewConfig({
    longName: 'Test', shortName: 'TST', region: 'metro', nodeType: 'stationary', role: 'CLIENT',
  });
  config.moduleConfig.mqtt = {
    ...(config.moduleConfig.mqtt || {}),
    enabled: true, address: 'mqtt.azmsh.net', username, password,
  };
  const result = ConfigChecker.check(config, 'metro', 'stationary');
  const mqtt = result.categories.find((category) => category.title === 'MQTT Configuration');
  const status = (title) => (mqtt.checks.find((item) => item.title === title) || {}).status;
  return { user: status('MQTT Username'), pass: status('MQTT Password') };
}

// A login of the test's own, set the way `mqtt-community.js` sets the real one.
const real = { user: MQTT_RECOMMENDATIONS.usernameHash, pass: MQTT_RECOMMENDATIONS.passwordHash };
MQTT_RECOMMENDATIONS.usernameHash = sha256Hex('test-user');
MQTT_RECOMMENDATIONS.passwordHash = sha256Hex('test-password-Zq81');
try {
  const right = mqttChecks('test-user', 'test-password-Zq81');
  check('the right login passes both checks', right.user === 'pass' && right.pass === 'pass',
    JSON.stringify(right));
  const wrong = mqttChecks('test-user', 'not-it');
  check('a wrong password still warns', wrong.pass === 'warn', JSON.stringify(wrong));
  const empty = mqttChecks('', '');
  check('an empty login still warns', empty.user === 'warn' && empty.pass === 'warn',
    JSON.stringify(empty));
} finally {
  MQTT_RECOMMENDATIONS.usernameHash = real.user;
  MQTT_RECOMMENDATIONS.passwordHash = real.pass;
}

const guessed = mqttChecks('meshdev', 'large4cats');
check('the public Meshtastic login does not pass as the AZ one',
  guessed.user === 'warn' && guessed.pass === 'warn', JSON.stringify(guessed));

process.exit(failed ? 1 : 0);
