// Licence: original TitanZero test code. The wp-config.php lines Supercharged hands out must use the constant names
// the Front Desk plugin reads (TZSEM_AI_Pairing: TZSEM_CENTRAL_SITE_SECRET and TZSEM_AI_PAIRING_ENDPOINT).
// The plugin was renamed from TZFD_ to TZSEM_; lines with the old names are ignored by the plugin, so pairing fails.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const routes = readFileSync(new URL('../../server/routes/core/front-desk-routes.ts', import.meta.url), 'utf8');

test('the create-connection answer gives the wp-config names the plugin reads', () => {
  assert.match(routes, /define\( 'TZSEM_CENTRAL_SITE_SECRET', '\$\{created\.siteSecret\}' \);/);
  assert.match(routes, /define\( 'TZSEM_AI_PAIRING_ENDPOINT', '\$\{pairingEndpoint\}' \);/);
  assert.doesNotMatch(routes, /define\( 'TZFD_/);
});
