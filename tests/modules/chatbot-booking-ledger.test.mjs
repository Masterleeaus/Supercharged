// Repeat-request keys, version checks and who cancelled, for chatbot bookings (#630).
// Run: node --test --experimental-transform-types tests/modules/chatbot-booking-ledger.test.mjs
// No database, no network. Storage is the in-memory implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createBookingRoutesService } from '../../server/modules/chatbot/booking-routes/bookings-adapter.ts';
import { createBookingRouter } from '../../server/modules/chatbot/booking-routes/router.ts';
import {
  createBookingService,
  createMemoryBookingStorage,
} from '../../server/modules/chatbot/bookings/index.ts';

const CO_A = '11111111-1111-4111-8111-111111111111';
const CO_B = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-14T00:00:00Z');
const EVERY_DAY = Object.fromEntries(
  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => [
    d,
    { enabled: true, start: '00:00', end: '23:59' },
  ]),
);
const KEY = 'req-0001-abcdef';
const USER = 'user:staff-1';

function harness() {
  let currentTime = NOW;
  const storage = createMemoryBookingStorage();
  const emitted = [];
  const events = { emit: async (companyId, event) => void emitted.push({ companyId, event }) };
  const service = createBookingService({ storage, now: () => currentTime, enabled: true, events });
  return { storage, service, emitted, setTime: (value) => { currentTime = new Date(value); } };
}

async function calendar(service, companyId = CO_A) {
  return service.createCalendar(companyId, {
    name: 'Front desk', timezone: 'Australia/Melbourne', availability: EVERY_DAY, buffer_minutes: 0,
  });
}

function body(calendarId, startsIso, minutes = 60) {
  const starts = new Date(startsIso);
  return {
    calendar_id: calendarId,
    customer_name: 'Sam Customer',
    customer_email: 'sam@example.com',
    starts_at: starts.toISOString(),
    ends_at: new Date(starts.getTime() + minutes * 60_000).toISOString(),
  };
}

const T1 = '2026-12-15T01:00:00.000Z';
const T2 = '2026-12-15T03:00:00.000Z';
const T3 = '2026-12-15T05:00:00.000Z';

async function rejectsStatus(promise, status) {
  await assert.rejects(promise, (e) => e.status === status, `expected status ${status}`);
}

test('a new booking starts at version 1 with no canceller', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, T1));
  assert.equal(booked.version, 1);
  assert.equal(booked.cancelledBy, null);
  assert.equal(booked.cancelledAt, null);
});

test('the same create key and request returns the first booking without a second booking or event', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const first = await h.service.book(CO_A, body(cal.id, T1), { idempotencyKey: KEY, actor: USER });
  const events = h.emitted.length;
  const again = await h.service.book(CO_A, body(cal.id, T1), { idempotencyKey: KEY, actor: USER });
  assert.equal(again.id, first.id);
  assert.equal(h.emitted.length, events);
  const all = await h.service.listAppointments(CO_A, cal.id, { from: '2026-12-14T00:00:00Z', to: '2026-12-16T00:00:00Z' });
  assert.equal(all.length, 1);
});

test('late connected create retry returns the committed receipt without revalidating the old slot', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const request = body(cal.id, T1);
  const opts = { idempotencyKey: KEY, actor: 'frontdesk:site-1' };
  const first = await h.service.book(CO_A, request, opts);
  const events = h.emitted.length;
  h.setTime(T2);
  // Simulate a changed/unavailable calendar; a committed request must not re-read it.
  h.storage.findCalendar = async () => { throw new Error('calendar changed'); };
  const again = await h.service.book(CO_A, request, opts);
  assert.equal(again.id, first.id);
  assert.equal(again.priceCents, first.priceCents);
  assert.equal(h.emitted.length, events);
  await rejectsStatus(h.service.book(CO_A, { ...request, customer_name: 'Changed' }, opts), 409);
  await rejectsStatus(h.service.book(CO_A, request, { ...opts, idempotencyKey: 'req-new-abcdef' }), 422);
  await rejectsStatus(h.service.book(CO_A, request, { ...opts, actor: 'frontdesk:site-2' }), 422);
  await rejectsStatus(h.service.book(CO_B, request, opts), 422);
  await rejectsStatus(h.service.book(CO_A, request), 422);
});

test('the same create key with a different request is refused with 409', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  await h.service.book(CO_A, body(cal.id, T1), { idempotencyKey: KEY, actor: USER });
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T2), { idempotencyKey: KEY, actor: USER }), 409);
});

test('keys are separate per actor and per company', async () => {
  const h = harness();
  const calA = await calendar(h.service, CO_A);
  const calB = await calendar(h.service, CO_B);
  const a1 = await h.service.book(CO_A, body(calA.id, T1), { idempotencyKey: KEY, actor: USER });
  const a2 = await h.service.book(CO_A, body(calA.id, T2), { idempotencyKey: KEY, actor: 'user:staff-2' });
  const b1 = await h.service.book(CO_B, body(calB.id, T1), { idempotencyKey: KEY, actor: USER });
  assert.notEqual(a1.id, a2.id);
  assert.notEqual(a1.id, b1.id);
});

test('a key needs a valid actor, and a bad key is refused', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T1), { idempotencyKey: KEY }), 422);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T1), { idempotencyKey: 'short', actor: USER }), 422);
});

test('cancel records who cancelled, bumps the version, and replays on the same key', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, T1));
  const opts = { by: 'customer', idempotencyKey: KEY, actor: USER };
  const cancelled = await h.service.cancel(CO_A, booked.id, 'Changed plans', opts);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.cancelledBy, 'customer');
  assert.ok(cancelled.cancelledAt instanceof Date);
  assert.equal(cancelled.version, 2);
  const events = h.emitted.length;
  const again = await h.service.cancel(CO_A, booked.id, 'Changed plans', opts);
  assert.equal(again.version, 2);
  assert.equal(h.emitted.length, events);
  // Without a key, a second cancel is an invalid status change.
  await rejectsStatus(h.service.cancel(CO_A, booked.id, 'Again'), 409);
});

test('cancel defaults to the owner side and refuses an unknown canceller', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, T1));
  await rejectsStatus(h.service.cancel(CO_A, booked.id, null, { by: 'robot' }), 422);
  const cancelled = await h.service.cancel(CO_A, booked.id, null);
  assert.equal(cancelled.cancelledBy, 'owner');
});

test('a stale expected version is refused for cancel and reschedule; the current one works', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, T1));
  const moved = await h.service.reschedule(CO_A, booked.id, { starts_at: T2, ends_at: T3 }, { expectedVersion: 1 });
  assert.equal(moved.version, 2);
  await rejectsStatus(
    h.service.reschedule(CO_A, booked.id, { starts_at: T1, ends_at: T2 }, { expectedVersion: 1 }), 409);
  await rejectsStatus(h.service.cancel(CO_A, booked.id, null, { expectedVersion: 1 }), 409);
  await rejectsStatus(h.service.cancel(CO_A, booked.id, null, { expectedVersion: 0 }), 422);
  const cancelled = await h.service.cancel(CO_A, booked.id, null, { expectedVersion: 2 });
  assert.equal(cancelled.version, 3);
});

test('a repeated reschedule key returns the moved booking without moving it twice', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, T1));
  const opts = { idempotencyKey: KEY, actor: USER };
  const moved = await h.service.reschedule(CO_A, booked.id, { starts_at: T2, ends_at: T3 }, opts);
  const again = await h.service.reschedule(CO_A, booked.id, { starts_at: T2, ends_at: T3 }, opts);
  assert.equal(again.version, moved.version);
  await rejectsStatus(h.service.reschedule(CO_A, booked.id, { starts_at: T1, ends_at: T2 }, opts), 409);
});

/* ---------- over HTTP: header, actor and expected version reach the service ---------- */

async function startHttp() {
  const h = harness();
  const base = h.storage;
  const numbers = new Map();
  const insertCalendar = base.insertCalendar;
  base.insertCalendar = async (companyId, input, now) => {
    const record = await insertCalendar(companyId, input, now);
    numbers.set(`${companyId}:${record.id}`, numbers.size + 1);
    return record;
  };
  base.calendarNumberOf = async (companyId, id) => numbers.get(`${companyId}:${id}`) ?? null;
  base.calendarIdForNumber = async (companyId, n) => {
    for (const [key, value] of numbers) {
      if (value === n && key.startsWith(`${companyId}:`)) return key.slice(companyId.length + 1);
    }
    return null;
  };
  const adapter = createBookingRoutesService({ service: h.service, storage: base });
  const app = express();
  const authenticate = (req, res, next) => {
    res.locals.companyId = CO_A;
    const user = req.headers['x-test-user'];
    if (typeof user === 'string') req.user = { id: user };
    next();
  };
  app.use('/api/chatbot', createBookingRouter({
    service: adapter,
    authenticate,
    requireRole: () => (_req, _res, next) => next(),
    env: { ENABLE_CHATBOT_BOOKING_ROUTES: 'true' },
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/chatbot`;
  await calendar(h.service);
  const call = async (method, path, { body, key, user = 'staff-1' } = {}) => {
    const headers = { 'content-type': 'application/json', 'x-test-user': user };
    if (key) headers['idempotency-key'] = key;
    const res = await fetch(`${url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  return { ...h, call, close: () => new Promise((resolve) => server.close(resolve)) };
}

const NEW = {
  calendarId: 1,
  startsAt: T1,
  endsAt: T2,
  metadata: { customer_name: 'Ana Ruiz', customer_email: 'ana@example.com' },
};

test('HTTP: a repeated POST with the same Idempotency-Key returns the same booking', async () => {
  const s = await startHttp();
  try {
    const first = await s.call('POST', '/bookings', { body: NEW, key: KEY });
    assert.equal(first.status, 201);
    assert.equal(first.json.version, 1);
    assert.equal(first.json.cancelledBy, null);
    const again = await s.call('POST', '/bookings', { body: NEW, key: KEY });
    assert.equal(again.json.id, first.json.id);
    // Same key from another user is a new request, and here the slot is taken.
    assert.equal((await s.call('POST', '/bookings', { body: NEW, key: KEY, user: 'staff-2' })).status, 409);
    // Same key and user with a different body is refused.
    assert.equal((await s.call('POST', '/bookings', { body: { ...NEW, startsAt: T2, endsAt: T3 }, key: KEY })).status, 409);
    // A client that lost its original response can retry after the slot begins.
    s.setTime(T3);
    const late = await s.call('POST', '/bookings', { body: NEW, key: KEY });
    assert.equal(late.status, 201);
    assert.equal(late.json.id, first.json.id);
    assert.equal((await s.call('POST', '/bookings', { body: NEW, key: 'req-new-abcdef' })).status, 422);
  } finally {
    await s.close();
  }
});

test('HTTP: expectedVersion guards move and cancel, and a staff cancel is recorded as the owner side', async () => {
  const s = await startHttp();
  try {
    const created = await s.call('POST', '/bookings', { body: NEW });
    const id = created.json.id;
    const moved = await s.call('PATCH', `/bookings/${id}`, { body: { startsAt: T2, endsAt: T3, expectedVersion: 1 } });
    assert.equal(moved.status, 200);
    assert.equal(moved.json.version, 2);
    const stale = await s.call('POST', `/bookings/${id}/cancel`, { body: { expectedVersion: 1 } });
    assert.equal(stale.status, 409);
    const cancelled = await s.call('POST', `/bookings/${id}/cancel`, { body: { reason: 'No longer needed', expectedVersion: 2 } });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.json.cancelledBy, 'owner');
    assert.equal(cancelled.json.version, 3);
    // A bad expectedVersion is a validation error.
    assert.equal((await s.call('POST', `/bookings/${id}/cancel`, { body: { expectedVersion: 0 } })).status, 400);
  } finally {
    await s.close();
  }
});
