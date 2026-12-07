/*
 * The AZ community MQTT login, for the Config check page.
 *
 * Upstream's checker (vendor/config-checker/js/checker.js) compares a
 * node's MQTT username and password with `MQTT_RECOMMENDATIONS` by
 * SHA-256. It ships both hashes as `null`, so the comparison could
 * never match, and every node read "Password does not match AZ
 * community credentials", the right login included.
 *
 * The vendored copy is not edited here (its PROVENANCE.md). The checker
 * reads `MQTT_RECOMMENDATIONS` each time it runs, so setting the two
 * hashes on that object is enough.
 *
 * Only the hashes ship, never the login. The community hands the login
 * out in the Discord #getting-started guide. The password is 13 random
 * letters and digits, about 77 bits, so its SHA-256 cannot be reversed
 * by guessing. The username is not a secret. To change either, put the
 * new `sha256Hex` value below (vendor/config-checker/js/sha256.js).
 */
import { MQTT_RECOMMENDATIONS } from './vendor/config-checker/js/constants.js';

export const COMMUNITY_USERNAME_HASH =
  '64962a1f276a1e9e778074e2da281f68da24083be7403db537ced9b13dbf3e19';
export const COMMUNITY_PASSWORD_HASH =
  '03c7686be333c5a00ad8f2ba610b681b78515c22932961b699d00bab6e5c3baf';

MQTT_RECOMMENDATIONS.usernameHash = COMMUNITY_USERNAME_HASH;
MQTT_RECOMMENDATIONS.passwordHash = COMMUNITY_PASSWORD_HASH;
