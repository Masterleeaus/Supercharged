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

test('pairing instructions name the plugin filter and put exact-host setup before the pairing code', () => {
  // Contract: TZSEM_AI_Pairing::FEATURE_HOSTS_FILTER in the standalone plugin.
  const ui = readFileSync(new URL('../../client/src/components/settings/FrontDeskConnections.tsx', import.meta.url), 'utf8');
  const guide = readFileSync(new URL('../../docs/FRONT_DESK_CONNECTION.md', import.meta.url), 'utf8');
  assert.match(ui, /Before entering the pairing code[^"\n]+tzsem_ai_feature_hosts/);
  assert(ui.indexOf('settings.frontDesk.featureHostBeforePairing') < ui.indexOf('settings.frontDesk.step2'));
  assert.doesNotMatch(ui, /tzfd_ai_feature_hosts/);
  assert.match(guide, /add the exact host with the `tzsem_ai_feature_hosts` filter before pairing/);
  assert(guide.indexOf('add the exact host with the `tzsem_ai_feature_hosts` filter before pairing') < guide.indexOf('enters the pairing code'));
  assert.doesNotMatch(guide, /tzfd_ai_feature_hosts/);
});
