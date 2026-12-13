// Issue #324: GET /widget/config/:token answers per Origin and from live state (business hours, credits,
// call slots). It must never be stored by a shared cache or handed from one site to another, so the handler
// sets Cache-Control: no-store and Vary: Origin, Referer before any answer, including 403 and 404.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SOURCE = readFileSync(new URL('../../server/modules/widget/public-widget-routes.ts', import.meta.url), 'utf8');

function configHandler() {
  const start = SOURCE.indexOf("router.get('/widget/config/:token'");
  assert.ok(start >= 0, 'config route is registered in public-widget-routes.ts');
  const next = SOURCE.indexOf('\nrouter.', start + 1);
  return SOURCE.slice(start, next === -1 ? undefined : next);
}

test('widget config sets no-store and varies by Origin and Referer before any response', () => {
  const body = configHandler();
  const noStore = body.indexOf("res.set('Cache-Control', 'no-store')");
  const varyOrigin = body.indexOf("res.vary('Origin')");
  const varyReferer = body.indexOf("res.vary('Referer')");
  const firstAnswer = Math.min(...['res.status(', 'res.json('].map((s) => body.indexOf(s)).filter((i) => i >= 0));
  for (const [name, at] of [['no-store', noStore], ['Vary: Origin', varyOrigin], ['Vary: Referer', varyReferer]]) {
    assert.ok(at >= 0, `${name} is set`);
    assert.ok(at < firstAnswer, `${name} is set before the first answer (404, 403 or 200)`);
  }
});

test('widget config refuses a request with no Origin or Referer when an allowlist is set', () => {
  const body = configHandler();
  assert.match(body, /const domain = widgetRequestDomain\(req\.headers\);/);
  assert.match(body, /if \(!isWidgetDomainAllowed\(widget\.allowedDomains, domain\)\)/);
  assert.doesNotMatch(body, /if \(domain && /, 'the old skip-when-empty check is gone');
});

test('every public widget route is rate limited', () => {
  assert.match(SOURCE, /router\.use\(apiRateLimiter\);/);
});
