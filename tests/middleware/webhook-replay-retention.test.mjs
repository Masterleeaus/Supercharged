import test from 'node:test';
import assert from 'node:assert/strict';
import { createReplayGuard } from '../../server/middleware/webhook-replay.ts';

const make = (options = {}) => {
  let now = 10000;
  const guard = createReplayGuard({ now: () => now, windowMs: 1000, maxEntries: 8, onFull: 'refuse', ...options });
  return { guard, set: value => { now = value; } };
};

test('future-dated event remains remembered through its last valid timestamp', () => {
  const { guard, set } = make();
  const input = { provider: 'voice-hosted', eventId: 'e1', timestampMs: 11000 };
  assert.equal(guard.check(input).accepted, true);
  set(11001);
  assert.equal(guard.check(input).reason, 'replay');
  set(12000);
  assert.equal(guard.check(input).reason, 'replay');
  set(12001);
  assert.equal(guard.check(input).reason, 'timestamp_out_of_window');
  assert.equal(guard.size(), 0);
});

test('short retention override cannot forget a still-valid signature', () => {
  const { guard, set } = make({ retentionMsByProvider: { p: 1 } });
  const input = { provider: 'p', eventId: 'e1', timestampMs: 10000 };
  assert.equal(guard.check(input).accepted, true);
  set(10002);
  assert.equal(guard.check(input).reason, 'replay');
});

test('invalid clock refuses checks without accepting or sweeping entries', () => {
  const { guard, set } = make();
  const input = { provider: 'p', eventId: 'e1', timestampMs: 10000 };
  assert.equal(guard.check(input).accepted, true);
  for (const value of [NaN, Infinity, -Infinity]) {
    set(value);
    assert.equal(guard.check({ ...input, eventId: 'new' }).reason, 'timestamp_out_of_window');
    assert.equal(guard.size(), 1);
  }
  set(10000);
  assert.equal(guard.check(input).reason, 'replay');
});

test('inherited provider names use ordinary retention rather than prototype properties', () => {
  const { guard, set } = make();
  assert.equal(guard.check({ provider: 'constructor', eventId: 'e1', timestampMs: 10000 }).accepted, true);
  set(11001);
  assert.equal(guard.check({ provider: 'p', eventId: 'e2', timestampMs: 11001 }).accepted, true);
  assert.equal(guard.size(), 1);
});

test('long provider retention and explicit failed-handler release are preserved', () => {
  const { guard, set } = make({ retentionMsByProvider: { p: 5000 } });
  const first = { provider: 'p', eventId: 'e1', timestampMs: 10000 };
  assert.equal(guard.check(first).accepted, true);
  set(14000);
  const fresh = { ...first, timestampMs: 14000 };
  assert.equal(guard.check(fresh).reason, 'replay');
  guard.forget(first);
  assert.equal(guard.check(fresh).accepted, true);
});

test('clock regression cannot make a swept event fresh again', () => {
  const { guard, set } = make();
  const event = { provider: 'p', eventId: 'original', timestampMs: 10000 };
  assert.equal(guard.check(event).accepted, true);
  set(11001);
  assert.equal(guard.check(event).reason, 'timestamp_out_of_window');
  assert.equal(guard.size(), 0);
  set(10000);
  assert.equal(guard.check(event).reason, 'timestamp_out_of_window');
  assert.equal(guard.check({ ...event, eventId: 'new' }).accepted, false);
  assert.equal(guard.size(), 0);
  set(11001);
  assert.equal(guard.check({ ...event, eventId: 'new', timestampMs: 11001 }).accepted, true);
});
