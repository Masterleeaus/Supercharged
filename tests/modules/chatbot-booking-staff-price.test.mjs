// Staff and server-side prices for chatbot bookings (#630).
// Run: node --test --experimental-transform-types tests/modules/chatbot-booking-staff-price.test.mjs
// No database, no network. Storage is the in-memory implementation, seeded with a catalogue and staff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createBookingRoutesService } from '../../server/modules/chatbot/booking-routes/bookings-adapter.ts';
import { createBookingRouter } from '../../server/modules/chatbot/booking-routes/router.ts';
import { createBookingService, createMemoryBookingStorage } from '../../server/modules/chatbot/bookings/index.ts';
import { priceForBooking } from '../../server/modules/chatbot/bookings/pricing.ts';

const CO_A = '11111111-1111-4111-8111-111111111111';
const CO_B = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-14T00:00:00Z');
const EVERY_DAY = Object.fromEntries(
  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => [
    d,
    { enabled: true, start: '00:00', end: '23:59' },
  ]),
);
const FIXED = 'aaaaaaaa-0000-4000-8000-000000000001';
const HOURLY = 'aaaaaaaa-0000-4000-8000-000000000002';
const RETIRED = 'aaaaaaaa-0000-4000-8000-000000000003';
const B_ONLY = 'bbbbbbbb-0000-4000-8000-000000000001';
const SERVICES = [
  { id: FIXED, companyId: CO_A, pricingMode: 'fixed', rateCents: 12000, currency: 'AUD', durationMinutes: 60, active: true },
  { id: HOURLY, companyId: CO_A, pricingMode: 'hourly', rateCents: 9000, currency: 'AUD', durationMinutes: 60, active: true, version: 4 },
  { id: RETIRED, companyId: CO_A, pricingMode: 'fixed', rateCents: 5000, currency: 'AUD', durationMinutes: 30, active: false },
  { id: B_ONLY, companyId: CO_B, pricingMode: 'fixed', rateCents: 1, currency: 'USD', durationMinutes: 60, active: true },
];
const STAFF = [
  { companyId: CO_A, userId: 'user-ana' },
  { companyId: CO_A, userId: 'user-ben' },
  { companyId: CO_B, userId: 'user-zoe' },
];

function harness() {
  const storage = createMemoryBookingStorage({ services: SERVICES, staff: STAFF });
  const service = createBookingService({ storage, now: () => NOW, enabled: true });
  return { storage, service };
}

async function calendar(service, companyId = CO_A, name = 'Front desk') {
  return service.createCalendar(companyId, { name, timezone: 'Australia/Melbourne', availability: EVERY_DAY, buffer_minutes: 0 });
}

function body(calendarId, startsIso, minutes = 60, extra = {}) {
  const starts = new Date(startsIso);
  return {
    calendar_id: calendarId,
    customer_name: 'Sam Customer',
    customer_email: 'sam@example.com',
    starts_at: starts.toISOString(),
    ends_at: new Date(starts.getTime() + minutes * 60_000).toISOString(),
    ...extra,
  };
}

const T1 = '2026-12-15T01:00:00.000Z';
const T1_30 = '2026-12-15T01:30:00.000Z';
const T3 = '2026-12-15T05:00:00.000Z';

async function rejectsStatus(promise, status, pattern) {
  await assert.rejects(promise, (e) => e.status === status && (!pattern || pattern.test(e.message)), `expected ${status}`);
}

test('a fixed service sets the price from the catalogue', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, T1, 60, { service_id: FIXED }));
  assert.equal(booked.priceCents, 12000);
  assert.equal(booked.currency, 'AUD');
  // The booking keeps which service priced it and that service's version (migration 0053, for the #668 handoff).
  assert.equal(booked.serviceId, FIXED);
  assert.equal(booked.serviceVersion, 1);
});

test('an hourly service is priced by length, rounded to the cent', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, T1, 50, { service_id: HOURLY }));
  assert.equal(booked.priceCents, 7500);
  assert.equal(booked.serviceId, HOURLY);
  assert.equal(booked.serviceVersion, 4);
  const svc = SERVICES[1];
  assert.equal(priceForBooking({ ...svc, rateCents: 1 }, new Date(T1), new Date(Date.parse(T1) + 30 * 60_000)).priceCents, 1);
  assert.equal(priceForBooking({ ...svc, rateCents: 1 }, new Date(T1), new Date(Date.parse(T1) + 29 * 60_000)).priceCents, 0);
});

test('a booking with no service has no price', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, T1));
  assert.equal(booked.priceCents, null);
  assert.equal(booked.currency, null);
  assert.equal(booked.staffUserId, null);
  assert.equal(booked.serviceId, null);
  assert.equal(booked.serviceVersion, null);
});

test('a price sent by the caller is refused', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T1, 60, { service_id: FIXED, price_cents: 1 })), 422, /price_cents/);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T1, 60, { currency: 'USD' })), 422, /currency/);
});

test('a fixed service must be booked for its own length', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T1, 30, { service_id: FIXED })), 422, /60 minutes/);
});

test('an inactive, unknown or other-company service is refused', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T1, 30, { service_id: RETIRED })), 422, /not available/);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T1, 60, { service_id: B_ONLY })), 404);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T1, 60, { service_id: 'aaaaaaaa-0000-4000-8000-00000000ffff' })), 404);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T1, 60, { service_id: 'not-a-uuid' })), 422, /UUID/);
});

test('staff must be an active member of the same company', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, T1, 60, { staff_user_id: 'user-ana' }));
  assert.equal(booked.staffUserId, 'user-ana');
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T3, 60, { staff_user_id: 'user-zoe' })), 422, /staff/);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T3, 60, { staff_user_id: 'nobody' })), 422, /staff/);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T3, 60, { staff_user_id: "x' or 1=1" })), 422, /staff_user_id/);
});

test('one staff member cannot be double booked across two calendars', async () => {
  const h = harness();
  const front = await calendar(h.service, CO_A, 'Front desk');
  const van = await calendar(h.service, CO_A, 'Van');
  await h.service.book(CO_A, body(front.id, T1, 60, { staff_user_id: 'user-ana' }));
  await rejectsStatus(h.service.book(CO_A, body(van.id, T1_30, 60, { staff_user_id: 'user-ana' })), 409);
  const other = await h.service.book(CO_A, body(van.id, T1_30, 60, { staff_user_id: 'user-ben' }));
  assert.equal(other.staffUserId, 'user-ben');
  const noStaff = await h.service.book(CO_A, body(van.id, T3, 60));
  assert.equal(noStaff.staffUserId, null);
});

test('a cancelled booking frees the staff member', async () => {
  const h = harness();
  const front = await calendar(h.service, CO_A, 'Front desk');
  const van = await calendar(h.service, CO_A, 'Van');
  const first = await h.service.book(CO_A, body(front.id, T1, 60, { staff_user_id: 'user-ana' }));
  await h.service.cancel(CO_A, first.id, 'moved');
  const second = await h.service.book(CO_A, body(van.id, T1, 60, { staff_user_id: 'user-ana' }));
  assert.equal(second.status, 'confirmed');
});

test('promoting a waitlisted booking checks the staff member across calendars', async () => {
  const h = harness();
  const front = await calendar(h.service, CO_A, 'Front desk');
  const van = await calendar(h.service, CO_A, 'Van');
  const waiting = await h.service.waitlist(CO_A, body(van.id, T1, 60, { staff_user_id: 'user-ana', service_id: FIXED }));
  assert.equal(waiting.priceCents, 12000);
  await h.service.book(CO_A, body(front.id, T1_30, 60, { staff_user_id: 'user-ana' }));
  await rejectsStatus(h.service.promote(CO_A, waiting.id), 409);
});

test('a move keeps the staff check and a priced booking keeps its length', async () => {
  const h = harness();
  const front = await calendar(h.service, CO_A, 'Front desk');
  const van = await calendar(h.service, CO_A, 'Van');
  await h.service.book(CO_A, body(front.id, T3, 60, { staff_user_id: 'user-ana' }));
  const priced = await h.service.book(CO_A, body(van.id, T1, 60, { staff_user_id: 'user-ana', service_id: FIXED }));
  const t3 = new Date(T3);
  await rejectsStatus(
    h.service.reschedule(CO_A, priced.id, { starts_at: t3.toISOString(), ends_at: new Date(t3.getTime() + 3_600_000).toISOString() }),
    409,
  );
  const later = new Date('2026-12-15T08:00:00.000Z');
  await rejectsStatus(
    h.service.reschedule(CO_A, priced.id, { starts_at: later.toISOString(), ends_at: new Date(later.getTime() + 1_800_000).toISOString() }),
    422,
    /keeps its length/,
  );
  const moved = await h.service.reschedule(CO_A, priced.id, {
    starts_at: later.toISOString(),
    ends_at: new Date(later.getTime() + 3_600_000).toISOString(),
  });
  assert.equal(moved.priceCents, 12000);
  assert.equal(moved.staffUserId, 'user-ana');
  assert.equal(moved.serviceId, FIXED);
  assert.equal(moved.serviceVersion, 1);
});

test('the repeat key covers the service and staff, so a changed request is a conflict', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const opts = { idempotencyKey: 'req-staff-0001', actor: 'user:owner' };
  const first = await h.service.book(CO_A, body(cal.id, T1, 60, { service_id: FIXED, staff_user_id: 'user-ana' }), opts);
  const again = await h.service.book(CO_A, body(cal.id, T1, 60, { service_id: FIXED, staff_user_id: 'user-ana' }), opts);
  assert.equal(again.id, first.id);
  await rejectsStatus(h.service.book(CO_A, body(cal.id, T1, 60, { service_id: FIXED, staff_user_id: 'user-ben' }), opts), 409);
});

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
    req.user = { id: 'owner-1' };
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
  const call = async (method, path, payload) => {
    const res = await fetch(`${url}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  return { ...h, call, close: () => new Promise((resolve) => server.close(resolve)) };
}

const NEW = {
  calendarId: 1,
  startsAt: T1,
  endsAt: '2026-12-15T02:00:00.000Z',
  metadata: { customer_name: 'Ana Ruiz', customer_email: 'ana@example.com' },
};

test('HTTP: a booking with a service and staff shows the server price and staff', async () => {
  const s = await startHttp();
  try {
    const res = await s.call('POST', '/bookings', { ...NEW, serviceId: FIXED, staffUserId: 'user-ana' });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    assert.equal(res.json.priceCents, 12000);
    assert.equal(res.json.currency, 'AUD');
    assert.equal(res.json.staffUserId, 'user-ana');
    assert.equal(res.json.serviceId, FIXED);
    assert.equal(res.json.serviceVersion, 1);
    const read = await s.call('GET', `/bookings/${res.json.id}`);
    assert.equal(read.json.priceCents, 12000);
    assert.equal(read.json.serviceId, FIXED);
  } finally {
    await s.close();
  }
});

test('HTTP: a price in the body is refused and nothing is booked', async () => {
  const s = await startHttp();
  try {
    const res = await s.call('POST', '/bookings', { ...NEW, serviceId: FIXED, priceCents: 1 });
    assert.equal(res.status, 400);
    const [cal] = await s.storage.listCalendars(CO_A);
    const all = await s.service.listAppointments(CO_A, cal.id, { from: '2026-12-14T00:00:00Z', to: '2026-12-16T00:00:00Z' });
    assert.equal(all.length, 0);
  } finally {
    await s.close();
  }
});

/* ---------- availability for one staff member and one service (#630) ---------- */

const DAY = { from: '2026-12-15T00:00:00.000Z', to: '2026-12-15T08:00:00.000Z' };
const starts = (result) => result.slots.map((s) => s.start);

test('availability for a staff member leaves out their bookings on other calendars', async () => {
  const h = harness();
  const front = await calendar(h.service, CO_A, 'Front desk');
  const van = await calendar(h.service, CO_A, 'Van');
  await h.service.book(CO_A, body(van.id, T1, 60, { staff_user_id: 'user-ana' }));
  const plain = await h.service.getAvailability(CO_A, front.id, { ...DAY, duration_minutes: 60 });
  assert.ok(starts(plain).includes(T1));
  const ana = await h.service.getAvailability(CO_A, front.id, { ...DAY, duration_minutes: 60, staff_user_id: 'user-ana' });
  assert.ok(!starts(ana).includes(T1));
  assert.deepEqual(ana.busy, [{ start: T1, end: '2026-12-15T02:00:00.000Z' }]);
  const ben = await h.service.getAvailability(CO_A, front.id, { ...DAY, duration_minutes: 60, staff_user_id: 'user-ben' });
  assert.ok(starts(ben).includes(T1));
});

test('availability refuses staff from another company', async () => {
  const h = harness();
  const front = await calendar(h.service);
  await rejectsStatus(h.service.getAvailability(CO_A, front.id, { ...DAY, staff_user_id: 'user-zoe' }), 422, /staff/);
});

test('availability takes the slot length from the service', async () => {
  const h = harness();
  const front = await calendar(h.service);
  const fixed = await h.service.getAvailability(CO_A, front.id, { ...DAY, service_id: FIXED });
  assert.equal(fixed.durationMinutes, 60);
  await rejectsStatus(h.service.getAvailability(CO_A, front.id, { ...DAY, service_id: FIXED, duration_minutes: 30 }), 422, /60 minutes/);
  const hourly = await h.service.getAvailability(CO_A, front.id, { ...DAY, service_id: HOURLY, duration_minutes: 90 });
  assert.equal(hourly.durationMinutes, 90);
  await rejectsStatus(h.service.getAvailability(CO_A, front.id, { ...DAY, service_id: RETIRED }), 422, /not available/);
  await rejectsStatus(h.service.getAvailability(CO_A, front.id, { ...DAY, service_id: B_ONLY }), 404);
  await rejectsStatus(h.service.getAvailability(CO_A, front.id, { ...DAY, price_cents: 1 }), 422, /price_cents/);
});
