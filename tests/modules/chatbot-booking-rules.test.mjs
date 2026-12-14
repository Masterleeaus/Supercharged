// Booking rules taken from the Scheduled donor (#630): strict local times, idempotency, reschedule.
// Run: node --test --experimental-transform-types tests/modules/chatbot-booking-rules.test.mjs
// No database, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPlaceTimezone,
  resolveLocalStart,
  resolveLocalTime,
  assertIdempotencyKey,
  canonicalJson,
  decideReplay,
  requestFingerprint,
  assertReschedulable,
  conflictsWithOthers,
  BookingValidationError,
} from '../../server/modules/chatbot/bookings/index.ts';

const MEL = 'Australia/Melbourne';
const CO_A = '11111111-1111-4111-8111-111111111111';
const CO_B = '22222222-2222-4222-8222-222222222222';

test('place timezones only: offset names are refused', () => {
  assert.equal(isPlaceTimezone(MEL), true);
  assert.equal(isPlaceTimezone('America/New_York'), true);
  assert.equal(isPlaceTimezone('UTC'), true);
  for (const bad of ['UTC+10', 'GMT-5', '+10:00', 'Etc/GMT-10', 'AEDT', 'Not/AZone', '']) {
    assert.equal(isPlaceTimezone(bad), false, bad);
  }
});

test('an ordinary Melbourne time resolves to one instant', () => {
  // 14 Dec 2026 is daylight time, UTC+11.
  assert.equal(resolveLocalStart('2026-12-14T09:30', MEL).toISOString(), '2026-12-13T22:30:00.000Z');
  // 15 Jun 2026 is standard time, UTC+10.
  assert.equal(resolveLocalStart('2026-06-15T09:30', MEL).toISOString(), '2026-06-14T23:30:00.000Z');
});

test('a start inside the spring-forward gap is refused', () => {
  // Melbourne skips 02:00 to 03:00 on Sunday 4 Oct 2026.
  assert.equal(resolveLocalTime(2026, 10, 4, 2, 30, MEL).kind, 'nonexistent');
  assert.throws(() => resolveLocalStart('2026-10-04T02:30', MEL), (e) => e instanceof BookingValidationError && /does not exist/.test(e.message));
  assert.equal(resolveLocalStart('2026-10-04T03:00', MEL).toISOString(), '2026-10-03T16:00:00.000Z');
});

test('a start that happens twice at fall-back is refused', () => {
  // Melbourne repeats 02:00 to 03:00 on Sunday 5 Apr 2026.
  const r = resolveLocalTime(2026, 4, 5, 2, 30, MEL);
  assert.equal(r.kind, 'ambiguous');
  assert.equal(r.later.getTime() - r.earlier.getTime(), 3_600_000);
  assert.throws(() => resolveLocalStart('2026-04-05T02:30', MEL), /happens twice/);
});

test('bad local starts and impossible dates are refused', () => {
  for (const bad of ['2026-12-14T09:30+11:00', '2026-12-14 09:30', '2026-12-14T24:00', '2026-02-30T09:00', '']) {
    assert.throws(() => resolveLocalStart(bad, MEL), BookingValidationError, bad);
  }
  assert.throws(() => resolveLocalStart('2026-12-14T09:30', 'UTC+11'), /place-based/);
});

test('idempotency keys: 8 to 100 safe characters', () => {
  assert.equal(assertIdempotencyKey('booking:abc-123_x.y'), 'booking:abc-123_x.y');
  for (const bad of ['short', 'a'.repeat(101), 'has space here', 'semi;colon!', 42, null]) {
    assert.throws(() => assertIdempotencyKey(bad), BookingValidationError);
  }
});

test('canonical JSON ignores key order and undefined fields', () => {
  const a = canonicalJson({ b: 1, a: { d: new Date('2026-12-14T00:00:00Z'), c: undefined } });
  const b = canonicalJson({ a: { d: '2026-12-14T00:00:00.000Z' }, b: 1 });
  assert.equal(a, b);
});

test('fingerprint depends on company, operation, actor and body', () => {
  const body = { calendarId: 'c1', startsAt: '2026-12-14T09:30' };
  const base = requestFingerprint(CO_A, 'create', 'customer', body);
  assert.equal(base, requestFingerprint(CO_A, 'create', 'customer', { startsAt: '2026-12-14T09:30', calendarId: 'c1' }));
  assert.notEqual(base, requestFingerprint(CO_B, 'create', 'customer', body));
  assert.notEqual(base, requestFingerprint(CO_A, 'cancel', 'customer', body));
  assert.notEqual(base, requestFingerprint(CO_A, 'create', 'owner', body));
  assert.notEqual(base, requestFingerprint(CO_A, 'create', 'customer', { ...body, startsAt: '2026-12-14T10:00' }));
  assert.match(base, /^[0-9a-f]{64}$/);
});

test('replay returns the stored result; a changed body is a 409', () => {
  assert.deepEqual(decideReplay(null, 'f1'), { kind: 'new' });
  assert.deepEqual(decideReplay({ fingerprint: 'f1', result: { id: 'b1' } }, 'f1'), { kind: 'replay', result: { id: 'b1' } });
  assert.throws(() => decideReplay({ fingerprint: 'f1', result: {} }, 'f2'), (e) => e.status === 409);
});

const NOW = new Date('2026-12-14T00:00:00Z');
const at = (iso) => new Date(iso);

test('reschedule: only confirmed bookings move', () => {
  const ok = { newStart: at('2026-12-20T00:00:00Z'), newEnd: at('2026-12-20T01:00:00Z'), now: NOW };
  assert.doesNotThrow(() => assertReschedulable({ status: 'confirmed', ...ok }));
  assert.throws(() => assertReschedulable({ status: 'cancelled', ...ok }), (e) => e.status === 409);
  assert.throws(() => assertReschedulable({ status: 'waitlisted', ...ok }), (e) => e.status === 409);
});

test('reschedule: future only, at most 366 days ahead, end after start', () => {
  const base = { status: 'confirmed', now: NOW };
  assert.throws(() => assertReschedulable({ ...base, newStart: at('2026-12-13T23:00:00Z'), newEnd: at('2026-12-14T01:00:00Z') }), /future/);
  assert.throws(() => assertReschedulable({ ...base, newStart: NOW, newEnd: at('2026-12-14T01:00:00Z') }), /future/);
  assert.doesNotThrow(() => assertReschedulable({ ...base, newStart: at('2027-12-15T00:00:00Z'), newEnd: at('2027-12-15T01:00:00Z') }));
  assert.throws(() => assertReschedulable({ ...base, newStart: at('2027-12-16T00:00:00Z'), newEnd: at('2027-12-16T01:00:00Z') }), /366 days/);
  assert.throws(() => assertReschedulable({ ...base, newStart: at('2026-12-20T01:00:00Z'), newEnd: at('2026-12-20T01:00:00Z') }), /after new start/);
  assert.throws(() => assertReschedulable({ ...base, newStart: new Date('x'), newEnd: at('2026-12-20T01:00:00Z') }), BookingValidationError);
});

test('reschedule: a booking never conflicts with itself', () => {
  const self = { id: 'b1', start: at('2026-12-20T00:00:00Z'), end: at('2026-12-20T01:00:00Z') };
  const other = { id: 'b2', start: at('2026-12-20T02:00:00Z'), end: at('2026-12-20T03:00:00Z') };
  // Moving b1 thirty minutes later overlaps only its own old slot.
  assert.equal(conflictsWithOthers('b1', { start: at('2026-12-20T00:30:00Z'), end: at('2026-12-20T01:30:00Z') }, [self, other]), false);
  // Moving b1 into b2's slot conflicts.
  assert.equal(conflictsWithOthers('b1', { start: at('2026-12-20T02:30:00Z'), end: at('2026-12-20T03:30:00Z') }, [self, other]), true);
  // A 60-minute buffer makes the gap before b2 too small.
  assert.equal(conflictsWithOthers('b1', { start: at('2026-12-20T00:30:00Z'), end: at('2026-12-20T01:30:00Z') }, [self, other], 3_600_000), true);
});
