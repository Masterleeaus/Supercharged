import test from 'node:test';
import assert from 'node:assert/strict';
import { signTelephonyEvent, verifyTelephonyEvent, processTelephonyEvent } from '../../server/modules/comms/telephony-event-adapter.ts';
import * as adapter from '../../server/modules/comms/telephony-event-adapter.ts';
import { createReplayGuard } from '../../server/middleware/webhook-replay.ts';

const now = 1800000000;
const secret = 'synthetic-shared-secret';
const scope = { provider: 'voice-hosted', tenantId: 'tenant-a', eventId: 'evt-1' };
const body = '{"event":"call_missed","callId":"test-call"}';
const headers = (signature, eventId = scope.eventId, timestamp = String(now)) => ({
  'x-telephony-timestamp': timestamp, 'x-telephony-event-id': eventId, 'x-telephony-signature': signature,
});
const input = (h, patch = {}) => ({ provider: scope.provider, tenantId: scope.tenantId, rawBody: body, headers: h, ...patch });
const deps = (signatureVersion) => ({ signatureVersion, guard: createReplayGuard({ now: () => now * 1000, windowMs: 300000, maxEntries: 100, onFull: 'refuse' }), secretFor: () => secret });
const sign = (s = scope, t = now, raw = body) => adapter.signTelephonyEventV2(secret, s, t, raw);
const bad = { accepted: false, reason: 'bad_signature' };

test('legacy contract remains compatible; header identity is not authenticated (documented limitation)', () => {
  const d = deps(undefined);
  const sig = signTelephonyEvent(secret, now, body);
  assert.equal(verifyTelephonyEvent(input(headers(sig)), d).accepted, true);
  assert.equal(verifyTelephonyEvent(input(headers(sig, 'evt-2')), d).accepted, true);
});
test('v2 accepts valid identity and rejects changed event ID before replay storage', () => {
  const d = deps('v2'); const sig = sign();
  assert.deepEqual(verifyTelephonyEvent(input(headers(sig, 'evt-2')), d), bad);
  assert.equal(d.guard.size(), 0);
  assert.equal(verifyTelephonyEvent(input(headers(sig)), d).accepted, true);
  assert.deepEqual(verifyTelephonyEvent(input(headers(sig)), d), { accepted: false, reason: 'replay' });
});
test('v2 binds provider and route tenant even when both tenants share a secret', () => {
  const d = deps('v2'); const h = headers(sign());
  assert.deepEqual(verifyTelephonyEvent(input(h, { tenantId: 'tenant-b' }), d), bad);
  assert.deepEqual(verifyTelephonyEvent(input(h, { provider: 'other' }), d), bad);
  assert.equal(d.guard.size(), 0);
  const other = { ...scope, tenantId: 'tenant-b' };
  assert.equal(verifyTelephonyEvent(input(headers(sign(other)), { tenantId: other.tenantId }), d).accepted, true);
  assert.equal(verifyTelephonyEvent(input(h), d).accepted, true);
});
test('v2 rejects body or timestamp substitution', () => {
  const d = deps('v2'); const sig = sign();
  assert.deepEqual(verifyTelephonyEvent(input(headers(sig), { rawBody: '{}' }), d), bad);
  assert.deepEqual(verifyTelephonyEvent(input(headers(sig, scope.eventId, String(now + 1))), d), bad);
  assert.equal(d.guard.size(), 0);
});
test('strict configuration does not downgrade to legacy, including unknown version', () => {
  const h = headers(signTelephonyEvent(secret, now, body));
  for (const version of ['v2', 'unknown', null]) {
    const d = deps(version); assert.deepEqual(verifyTelephonyEvent(input(h), d), bad); assert.equal(d.guard.size(), 0);
  }
  assert.deepEqual(verifyTelephonyEvent(input(headers(sign())), deps(undefined)), bad);
});
test('v2 rejects ambiguous headers, malformed identifiers and timestamps', () => {
  const d = deps('v2'); const h = headers(sign());
  for (const key of Object.keys(h)) assert.equal(verifyTelephonyEvent(input({ ...h, [key]: [h[key], h[key]] }), d).accepted, false);
  for (const timestamp of ['01800000000', '1.8e9', '1800000000.0', ' 1800000000 ', '9007199254740991']) assert.equal(verifyTelephonyEvent(input(headers(sign(), scope.eventId, timestamp)), d).accepted, false);
  for (const eventId of ['', 'evt\u0000bad', 'a'.repeat(257)]) assert.equal(verifyTelephonyEvent(input(headers(sign(), eventId)), d).accepted, false);
  assert.equal(verifyTelephonyEvent(input(h, { provider: 'bad:scope' }), d).accepted, false);
  assert.equal(d.guard.size(), 0);
});
test('v2 signer rejects invalid scope and noninteger timestamp', () => {
  assert.throws(() => sign({ ...scope, tenantId: '' }), TypeError);
  assert.throws(() => sign(scope, now + 0.1), TypeError);
});
test('v2 uses same event ID across fresh timestamps and preserves retry after failure', async () => {
  const d = deps('v2'); let called = 0;
  const run = (h, handler) => processTelephonyEvent(input(h), d, handler);
  await assert.rejects(run(headers(sign()), async () => { called++; throw Error('no commit'); }), /no commit/);
  assert.equal(d.guard.size(), 0);
  assert.deepEqual(await run(headers(sign()), async () => { called++; return 'ok'; }), { accepted: true, result: 'ok' });
  assert.deepEqual(await run(headers(sign(scope, now + 1), scope.eventId, String(now + 1)), async () => { called++; }), { accepted: false, reason: 'replay' });
  assert.equal(called, 2);
});
