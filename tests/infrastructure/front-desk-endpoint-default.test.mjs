// #477: with no endpoint settings, the server advertises Titan Zero's only app host to paired Front Desk sites.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const routes = readFileSync(new URL('../../server/routes/core/front-desk-routes.ts', import.meta.url), 'utf8');

test('the default feature endpoint is the canonical titanzero.pro AI path', () => {
  const m = routes.match(/export const DEFAULT_FEATURE_ENDPOINT = "([^"]+)";/);
  assert.ok(m, 'DEFAULT_FEATURE_ENDPOINT is declared');
  const u = new URL(m[1]);
  assert.equal(u.protocol, 'https:');
  assert.equal(u.host, 'titanzero.pro');
  assert.equal(u.pathname, '/api/tzfd/v1/ai');
});

test('the default pairing endpoint follows the feature host, and settings still override both', () => {
  assert.match(routes, /httpsUrl\(process\.env\.TZFD_FEATURE_ENDPOINT, DEFAULT_FEATURE_ENDPOINT\)/);
  assert.match(routes, /httpsUrl\(process\.env\.TZFD_PAIRING_ENDPOINT, new URL\(TZFD_PAIR_PATH, featureEndpoint\)\.href\)/);
  assert.equal(new URL('/api/tzfd/pair', 'https://titanzero.pro/api/tzfd/v1/ai').href, 'https://titanzero.pro/api/tzfd/pair');
});

test('the Front Desk routes no longer name the retired superchargedat.work host', () => {
  assert.doesNotMatch(routes, /superchargedat\.work/);
});
