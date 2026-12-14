/**
 * POST /api/auth/refresh is rate limited per IP (#471 phase 1).
 * Run: node --test --experimental-transform-types tests/middleware/refresh-rate-limit.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { refreshRateLimiter, REFRESH_RATE_LIMIT } from '../../server/middleware/rateLimiter.ts';

function fakeReq(ip) {
  return { ip, socket: { remoteAddress: ip } };
}
function fakeRes() {
  const headers = {};
  return { headers, setHeader: (k, v) => { headers[k] = v; } };
}
function run(ip) {
  let passedError;
  const res = fakeRes();
  refreshRateLimiter(fakeReq(ip), res, (err) => { passedError = err; });
  return { error: passedError, res };
}

test(`allows ${REFRESH_RATE_LIMIT.maxRequests} a minute per IP, then refuses with Retry-After`, () => {
  const ip = '203.0.113.7';
  for (let i = 0; i < REFRESH_RATE_LIMIT.maxRequests; i++) {
    assert.equal(run(ip).error, undefined, `request ${i + 1} was refused`);
  }
  const refused = run(ip);
  assert.ok(refused.error, 'request over the limit was allowed');
  assert.ok(Number(refused.res.headers['Retry-After']) >= 1);
});

test('another IP has its own count', () => {
  assert.equal(run('203.0.113.8').error, undefined);
});

test('the refresh route uses the limiter', () => {
  const src = readFileSync(new URL('../../server/routes/auth-routes.ts', import.meta.url), 'utf8');
  assert.match(src, /router\.post\("\/api\/auth\/refresh", refreshRateLimiter,/);
});
