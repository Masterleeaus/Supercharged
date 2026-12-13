// Security regression test: no appointment-family webhook URL carries the shared secret (issue #343).
// Uses fake values only. Run: node --test --experimental-transform-types tests/security/webhook-secret-url-free.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';

console.log = () => {};
console.info = () => {};
console.warn = () => {};

const RESOLVE_HOOK = `
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\\.[cm]?[jt]s$/.test(specifier)) {
    for (const candidate of [specifier + '.ts', specifier + '/index.ts']) {
      const url = new URL(candidate, context.parentURL);
      if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
    }
  }
  return next(specifier, context);
}
`;
register('data:text/javascript,' + encodeURIComponent(RESOLVE_HOOK), import.meta.url);

const FAKE_SECRET = 'fake-appointment-secret-for-tests-0002';
process.env.APPOINTMENT_WEBHOOK_SECRET = FAKE_SECRET;
process.env.NODE_ENV = 'test';

const { APPOINTMENT_WEBHOOK_SECRET_HEADER, authenticateAppointmentRequest } = await import('../../server/services/appointment-elevenlabs-tool.ts');
const { getPlayAudioWebhookTool } = await import('../../server/services/play-audio-elevenlabs-tool.ts');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

test('play-audio tool URL contains no secret and the secret is in the header', () => {
  const tool = getPlayAudioWebhookTool('node-abcdefgh', 'https://example.test/a.mp3', 'a.mp3', false, true, 'el_agent_12345678');
  assert.ok(!tool.api_schema.url.includes(FAKE_SECRET), 'secret leaked into play-audio URL');
  assert.equal(tool.api_schema.url.endsWith('/api/elevenlabs/tools/play-audio/el_agent_12345678'), true);
  assert.equal(tool.api_schema.headers[APPOINTMENT_WEBHOOK_SECRET_HEADER], FAKE_SECRET);
});

test('messaging tool builders take the secret out of their URLs', () => {
  for (const rel of ['server/services/elevenlabs.ts', 'server/services/openai-voice-agent/hydrator.ts']) {
    const src = read(rel);
    assert.ok(!/webhooks\/messaging\/[a-z-]+\/\$\{secret\}/.test(src), `${rel} still puts the secret in a messaging URL`);
  }
  const el = read('server/services/elevenlabs.ts');
  const headerUses = el.match(/\[APPOINTMENT_WEBHOOK_SECRET_HEADER\]: secret/g) || [];
  assert.equal(headerUses.length, 3, 'all three messaging tools must send the secret in the header');
});

test('header-first authentication: missing, wrong and right header', () => {
  assert.equal(authenticateAppointmentRequest({ headerToken: undefined, pathToken: undefined }, FAKE_SECRET, {}).ok, false);
  assert.equal(authenticateAppointmentRequest({ headerToken: 'wrong-value-of-same-length-xx', pathToken: undefined }, FAKE_SECRET, {}).ok, false);
  assert.equal(authenticateAppointmentRequest({ headerToken: FAKE_SECRET, pathToken: undefined }, FAKE_SECRET, {}).ok, true);
});

test('a URL token is never accepted, even when correct and even with the old flag set', () => {
  process.env.APPOINTMENT_WEBHOOK_ALLOW_URL_TOKEN = 'true';
  try {
    assert.equal(authenticateAppointmentRequest({ headerToken: undefined, pathToken: FAKE_SECRET }, FAKE_SECRET).ok, false);
    assert.equal(authenticateAppointmentRequest({ headerToken: 'not-the-secret-value-xxxxxxxxxxxx', pathToken: FAKE_SECRET }, FAKE_SECRET).ok, false);
  } finally {
    delete process.env.APPOINTMENT_WEBHOOK_ALLOW_URL_TOKEN;
  }
});

test('no route or code path reads an appointment secret from the URL', () => {
  const routes = read('server/routes/core/provider-webhook-routes.ts');
  assert.ok(!routes.includes('/api/webhooks/elevenlabs/appointment/:token/'), 'legacy appointment token route is back');
  assert.ok(!routes.includes('/api/elevenlabs/tools/play-audio/:token/'), 'legacy play-audio token route is back');
  for (const rel of ['server/services/appointment-elevenlabs-tool.ts', 'server/routes/webhook-modules/appointment-tool-webhook.ts', 'server/routes/core/provider-webhook-routes.ts']) {
    assert.ok(!read(rel).includes('APPOINTMENT_WEBHOOK_ALLOW_URL_TOKEN'), `${rel} still reads the legacy flag`);
  }
});
