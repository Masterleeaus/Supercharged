import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('all Front Desk company admin routes require current native owner/admin membership', () => {
  const source = readFileSync(new URL('../../server/routes/core/front-desk-routes.ts', import.meta.url), 'utf8');
  assert.match(source, /const requireAdmin = customerAccess\(pool, true\)/);
  assert.doesNotMatch(source, /requireRole\(["']admin["']\)/);
  const routes = [
    ['get', 'FRONT_DESK_CONNECTIONS_PATH'],
    ['post', 'FRONT_DESK_CONNECTIONS_PATH'],
    ['get', 'FRONT_DESK_AI_USAGE_PATH'],
    ['post', '${FRONT_DESK_CONNECTIONS_PATH}/:id/pairing-code'],
    ['delete', '${FRONT_DESK_CONNECTIONS_PATH}/:id'],
    ['get', '${FRONT_DESK_CONNECTIONS_PATH}/:id/paid-grant'],
    ['put', '${FRONT_DESK_CONNECTIONS_PATH}/:id/paid-grant'],
  ];
  for (const [method, path] of routes) {
    const expression = path.startsWith('$') ? '`' + path + '`' : path;
    assert.ok(source.includes('app.' + method + '(' + expression + ', authenticateToken, companyScope, requireAdmin, apiRateLimiter,'), method + ' ' + path);
  }
});
