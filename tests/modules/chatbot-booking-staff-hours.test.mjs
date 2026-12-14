// Staff weekly hours and time off for chatbot bookings (#630, Scheduled map scenario 10, migration 0055).
// Run: node --test --experimental-transform-types tests/modules/chatbot-booking-staff-hours.test.mjs
// No database, no network. Storage is the in-memory implementation, seeded with staff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createBookingRoutesService } from '../../server/modules/chatbot/booking-routes/bookings-adapter.ts';
import { createBookingRouter } from '../../server/modules/chatbot/booking-routes/router.ts';
import { createBookingService, createMemoryBookingStorage } from '../../server/modules/chatbot/bookings/index.ts';
import { intersectWindows } from '../../server/modules/chatbot/bookings/availability.ts';

const CO_A = '11111111-1111-4111-8111-111111111111';
const CO_B = '22222222-2222-4222-8222-222222222222';
// Melbourne is UTC+11 in December. 2026-12-15 is a Tuesday.
const NOW = new Date('2026-12-14T00:00:00Z');
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const EVERY_DAY = Object.fromEntries(DAYS.map((d) => [d, { enabled: true, start: '00:00', end: '23:59' }]));
// Ana works 09:00 to 17:00 Melbourne time on Tuesdays only: 2026-12-14T22:00Z to 2026-12-15T06:00Z.
const ANA_TUESDAY = { timezone: 'Australia/Melbourne', availability: { tuesday: { enabled: true, start: '09:00', end: '17:00' } } };
const STAFF = [
  { companyId: CO_A, userId: 'user-ana' },
  { companyId: CO_A, userId: 'user-ben' },
  { companyId: CO_B, userId: 'user-zoe' },
];

function harness() {
  const storage = createMemoryBookingStorage({ staff: STAFF });
  const service = createBookingService({ storage, now: () => NOW, enabled: true });
  return { storage, service };
}

async function calendar(service, companyId = CO_A, name = 'Front desk', bufferMinutes = 0) {
  return service.createCalendar(companyId, {
    name,
    timezone: 'Australia/Melbourne',
    availability: EVERY_DAY,
    buffer_minutes: bufferMinutes,
  });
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

const plusMinutes = (iso, minutes) => new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
const NOON = '2026-12-15T01:00:00.000Z'; // 12:00 Tuesday Melbourne
const EVENING = '2026-12-15T07:00:00.000Z'; // 18:00 Tuesday Melbourne
const WEDNESDAY_NOON = '2026-12-16T01:00:00.000Z';
const DAY = { from: '2026-12-14T13:00:00.000Z', to: '2026-12-15T13:00:00.000Z' }; // all of Tuesday, Melbourne
const starts = (result) => result.slots.map((s) => s.start);

async function rejectsStatus(promise, status, pattern) {
  await assert.rejects(promise, (e) => e.status === status && (!pattern || pattern.test(e.message)), `expected ${status}`);
}

test('a staff member with no hours of their own follows the calendar', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  assert.equal(await h.service.getStaffHours(CO_A, 'user-ana'), null);
  const booked = await h.service.book(CO_A, body(cal.id, EVENING, 60, { staff_user_id: 'user-ana' }));
  assert.equal(booked.staffUserId, 'user-ana');
});

test('with hours stored, a booking must fit both the calendar and the staff member', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const hours = await h.service.setStaffHours(CO_A, 'user-ana', ANA_TUESDAY);
  assert.equal(hours.version, 1);
  await rejectsStatus(
    h.service.book(CO_A, body(cal.id, EVENING, 60, { staff_user_id: 'user-ana' })),
    422,
    /staff member's working hours/,
  );
  // A day missing from their hours offers no time with them.
  await rejectsStatus(
    h.service.book(CO_A, body(cal.id, WEDNESDAY_NOON, 60, { staff_user_id: 'user-ana' })),
    422,
    /staff member's working hours/,
  );
  // A booking that runs past the end of their day is refused too.
  await rejectsStatus(
    h.service.book(CO_A, body(cal.id, '2026-12-15T05:30:00.000Z', 60, { staff_user_id: 'user-ana' })),
    422,
    /staff member's working hours/,
  );
  await h.service.book(CO_A, body(cal.id, NOON, 60, { staff_user_id: 'user-ana' }));
  // Other staff and calendar-only bookings are not affected.
  await h.service.book(CO_A, body(cal.id, EVENING, 60, { staff_user_id: 'user-ben' }));
  await h.service.book(CO_A, body(cal.id, plusMinutes(EVENING, 120), 60));
});

test('the calendar message still wins when the calendar itself is closed', async () => {
  const h = harness();
  const cal = await h.service.createCalendar(CO_A, {
    name: 'Weekdays',
    timezone: 'Australia/Melbourne',
    availability: { tuesday: { enabled: true, start: '09:00', end: '12:00' } },
    buffer_minutes: 0,
  });
  await h.service.setStaffHours(CO_A, 'user-ana', ANA_TUESDAY);
  await rejectsStatus(
    h.service.book(CO_A, body(cal.id, NOON, 60, { staff_user_id: 'user-ana' })),
    422,
    /^Requested time is outside working hours$/,
  );
});

test('a switched-off day offers no time with that person', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  await h.service.setStaffHours(CO_A, 'user-ana', {
    timezone: 'Australia/Melbourne',
    availability: { tuesday: { enabled: false, start: '09:00', end: '17:00' } },
  });
  const free = await h.service.getAvailability(CO_A, cal.id, { ...DAY, duration_minutes: 60, staff_user_id: 'user-ana' });
  assert.deepEqual(free.slots, []);
});

test('availability with a staff member keeps to their hours', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  await h.service.setStaffHours(CO_A, 'user-ana', ANA_TUESDAY);
  const ana = await h.service.getAvailability(CO_A, cal.id, { ...DAY, duration_minutes: 60, staff_user_id: 'user-ana' });
  assert.equal(starts(ana)[0], '2026-12-14T22:00:00.000Z');
  assert.equal(starts(ana).at(-1), '2026-12-15T05:00:00.000Z');
  assert.equal(ana.slots.length, 8);
  const plain = await h.service.getAvailability(CO_A, cal.id, { ...DAY, duration_minutes: 60 });
  assert.ok(starts(plain).includes(EVENING));
});

test('staff hours in their own timezone are read in that timezone', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  // 09:00 to 17:00 in Perth (UTC+8) is 01:00Z to 09:00Z.
  await h.service.setStaffHours(CO_A, 'user-ana', {
    timezone: 'Australia/Perth',
    availability: { tuesday: { enabled: true, start: '09:00', end: '17:00' } },
  });
  await rejectsStatus(
    h.service.book(CO_A, body(cal.id, '2026-12-15T00:30:00.000Z', 30, { staff_user_id: 'user-ana' })),
    422,
    /staff member's working hours/,
  );
  await h.service.book(CO_A, body(cal.id, NOON, 60, { staff_user_id: 'user-ana' }));
  await h.service.book(CO_A, body(cal.id, '2026-12-15T08:00:00.000Z', 60, { staff_user_id: 'user-ana' }));
});

test('time off removes slots and refuses a booking, with the calendar buffer', async () => {
  const h = harness();
  const cal = await calendar(h.service, CO_A, 'Front desk', 15);
  const { timeOff, overlappingBookings } = await h.service.addTimeOff(CO_A, 'user-ana', {
    starts_at: '2026-12-15T02:00:00.000Z',
    ends_at: '2026-12-15T04:00:00.000Z',
    reason: 'Dentist',
  });
  assert.equal(timeOff.reason, 'Dentist');
  assert.deepEqual(overlappingBookings, []);
  await rejectsStatus(
    h.service.book(CO_A, body(cal.id, '2026-12-15T02:30:00.000Z', 30, { staff_user_id: 'user-ana' })),
    422,
    /away/,
  );
  // Ends at 02:00 exactly, but the 15-minute buffer reaches into the time off.
  await rejectsStatus(h.service.book(CO_A, body(cal.id, NOON, 60, { staff_user_id: 'user-ana' })), 422, /away/);
  await h.service.book(CO_A, body(cal.id, NOON, 45, { staff_user_id: 'user-ana' }));
  // Someone else is free then.
  await h.service.book(CO_A, body(cal.id, '2026-12-15T02:30:00.000Z', 30, { staff_user_id: 'user-ben' }));

  const ana = await h.service.getAvailability(CO_A, cal.id, { ...DAY, duration_minutes: 60, staff_user_id: 'user-ana' });
  assert.ok(!starts(ana).includes('2026-12-15T02:00:00.000Z'));
  assert.ok(!starts(ana).includes('2026-12-15T03:00:00.000Z'));
  assert.ok(ana.busy.some((b) => b.start === '2026-12-15T02:00:00.000Z' && b.end === '2026-12-15T04:00:00.000Z'));
  // The reason never shows in availability.
  assert.ok(!JSON.stringify(ana).includes('Dentist'));
});

test('time off over an existing booking keeps the booking and names it', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, NOON, 60, { staff_user_id: 'user-ana' }));
  const { overlappingBookings } = await h.service.addTimeOff(CO_A, 'user-ana', {
    starts_at: '2026-12-15T00:00:00.000Z',
    ends_at: '2026-12-15T06:00:00.000Z',
  });
  assert.deepEqual(overlappingBookings.map((b) => b.id), [booked.id]);
  const still = (await h.storage.findAppointment(CO_A, booked.id));
  assert.equal(still.status, 'confirmed');
});

test('moving or promoting a booking into time off is refused', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, EVENING, 60, { staff_user_id: 'user-ana' }));
  const waiting = await h.service.waitlist(CO_A, body(cal.id, plusMinutes(EVENING, 120), 60, { staff_user_id: 'user-ana' }));
  await h.service.addTimeOff(CO_A, 'user-ana', { starts_at: '2026-12-15T00:00:00.000Z', ends_at: '2026-12-15T02:00:00.000Z' });
  await h.service.addTimeOff(CO_A, 'user-ana', { starts_at: plusMinutes(EVENING, 120), ends_at: plusMinutes(EVENING, 180) });
  await rejectsStatus(
    h.service.reschedule(CO_A, booked.id, { starts_at: NOON, ends_at: plusMinutes(NOON, 60) }),
    422,
    /away/,
  );
  await rejectsStatus(h.service.promote(CO_A, waiting.id), 422, /away/);
});

test('moving a booking outside the staff member\'s hours is refused', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  await h.service.setStaffHours(CO_A, 'user-ana', ANA_TUESDAY);
  const booked = await h.service.book(CO_A, body(cal.id, NOON, 60, { staff_user_id: 'user-ana' }));
  await rejectsStatus(
    h.service.reschedule(CO_A, booked.id, { starts_at: EVENING, ends_at: plusMinutes(EVENING, 60) }),
    422,
    /staff member's working hours/,
  );
  const moved = await h.service.reschedule(CO_A, booked.id, { starts_at: plusMinutes(NOON, 120), ends_at: plusMinutes(NOON, 180) });
  assert.equal(moved.startsAt.toISOString(), plusMinutes(NOON, 120));
});

test('storage refuses a booking inside time off even when the service check is skipped', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  await h.service.addTimeOff(CO_A, 'user-ana', { starts_at: '2026-12-15T00:00:00.000Z', ends_at: '2026-12-15T02:00:00.000Z' });
  const result = await h.storage.insertAppointment(
    CO_A,
    {
      calendarId: cal.id,
      conversationId: null,
      customerName: 'Sam',
      customerEmail: null,
      customerPhone: null,
      startsAt: new Date(NOON),
      endsAt: new Date(plusMinutes(NOON, 60)),
      status: 'confirmed',
      metadata: null,
      staffUserId: 'user-ana',
    },
    { calendarId: cal.id, startsAt: new Date(NOON), endsAt: new Date(plusMinutes(NOON, 60)), bufferMs: 0, staffUserId: 'user-ana' },
    NOW,
  );
  assert.deepEqual(result, { ok: false, reason: 'overlap' });
});

test('saving hours with a stale version is refused, and clearing them falls back to the calendar', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const first = await h.service.setStaffHours(CO_A, 'user-ana', ANA_TUESDAY);
  const second = await h.service.setStaffHours(CO_A, 'user-ana', ANA_TUESDAY, { expectedVersion: first.version });
  assert.equal(second.version, 2);
  await rejectsStatus(h.service.setStaffHours(CO_A, 'user-ana', ANA_TUESDAY, { expectedVersion: 1 }), 409);
  // With a version and nothing stored, the write is refused too.
  await rejectsStatus(h.service.setStaffHours(CO_A, 'user-ben', ANA_TUESDAY, { expectedVersion: 1 }), 409);
  assert.equal(await h.service.clearStaffHours(CO_A, 'user-ana'), true);
  assert.equal(await h.service.clearStaffHours(CO_A, 'user-ana'), false);
  await h.service.book(CO_A, body(cal.id, EVENING, 60, { staff_user_id: 'user-ana' }));
});

test('hours and time off stay inside one company', async () => {
  const h = harness();
  await rejectsStatus(h.service.setStaffHours(CO_A, 'user-zoe', ANA_TUESDAY), 422, /staff/);
  await rejectsStatus(
    h.service.addTimeOff(CO_A, 'user-zoe', { starts_at: NOON, ends_at: plusMinutes(NOON, 60) }),
    422,
    /staff/,
  );
  await h.service.setStaffHours(CO_A, 'user-ana', ANA_TUESDAY);
  const { timeOff } = await h.service.addTimeOff(CO_A, 'user-ana', { starts_at: NOON, ends_at: plusMinutes(NOON, 60) });
  assert.equal(await h.service.getStaffHours(CO_B, 'user-ana'), null);
  assert.deepEqual(await h.service.listTimeOff(CO_B, 'user-ana', DAY), []);
  assert.equal(await h.service.removeTimeOff(CO_B, 'user-ana', timeOff.id), false);
  assert.equal((await h.service.listTimeOff(CO_A, 'user-ana', DAY)).length, 1);
  assert.equal(await h.service.removeTimeOff(CO_A, 'user-ben', timeOff.id), false);
  assert.equal(await h.service.removeTimeOff(CO_A, 'user-ana', timeOff.id), true);
  assert.deepEqual(await h.service.listTimeOff(CO_A, 'user-ana', DAY), []);
});

test('bad hours and time off are refused', async () => {
  const h = harness();
  // Overnight shifts are not supported for the first release.
  await rejectsStatus(
    h.service.setStaffHours(CO_A, 'user-ana', {
      timezone: 'Australia/Melbourne',
      availability: { tuesday: { enabled: true, start: '22:00', end: '06:00' } },
    }),
    422,
  );
  await rejectsStatus(h.service.setStaffHours(CO_A, 'user-ana', { timezone: 'Australia/Melbourne' }), 422, /availability/);
  await rejectsStatus(h.service.setStaffHours(CO_A, 'user-ana', { ...ANA_TUESDAY, timezone: 'Mars/Base' }), 422, /timezone/);
  await rejectsStatus(h.service.setStaffHours(CO_A, 'user-ana', { ...ANA_TUESDAY, company_id: CO_B }), 422);
  await rejectsStatus(h.service.setStaffHours(CO_A, 'bad id!', ANA_TUESDAY), 422, /staff_user_id/);
  await rejectsStatus(
    h.service.addTimeOff(CO_A, 'user-ana', { starts_at: NOON, ends_at: NOON }),
    422,
    /after starts_at/,
  );
  await rejectsStatus(
    h.service.addTimeOff(CO_A, 'user-ana', { starts_at: '2026-12-15T00:00:00Z', ends_at: '2027-12-17T00:00:00Z' }),
    422,
    /366 days/,
  );
  await rejectsStatus(
    h.service.addTimeOff(CO_A, 'user-ana', { starts_at: NOON, ends_at: plusMinutes(NOON, 60), reason: 'x'.repeat(501) }),
    422,
  );
  await rejectsStatus(h.service.removeTimeOff(CO_A, 'user-ana', 'not-a-uuid'), 422);
});

test('intersectWindows keeps only the shared parts', () => {
  const d = (h) => new Date(Date.UTC(2026, 11, 15, h));
  const out = intersectWindows(
    [{ start: d(0), end: d(6) }, { start: d(8), end: d(12) }],
    [{ start: d(4), end: d(10) }],
  );
  assert.deepEqual(out, [{ start: d(4), end: d(6) }, { start: d(8), end: d(10) }]);
  assert.deepEqual(intersectWindows([{ start: d(0), end: d(2) }], [{ start: d(2), end: d(4) }]), []);
});

/* ---------- HTTP routes for the owner's settings (#630) ---------- */

async function startHttp(role = 'admin') {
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
    req.user = { id: 'owner-1', role };
    next();
  };
  const requireRole = (...roles) => (req, res, next) =>
    roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Forbidden' });
  app.use('/api/chatbot', createBookingRouter({
    service: adapter,
    authenticate,
    requireRole,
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

test('HTTP: an owner sets, reads, updates and clears a staff member\'s hours', async () => {
  const s = await startHttp();
  try {
    assert.deepEqual((await s.call('GET', '/staff/user-ana/hours')).json, { hours: null });
    const set = await s.call('PUT', '/staff/user-ana/hours', ANA_TUESDAY);
    assert.equal(set.status, 200, JSON.stringify(set.json));
    assert.equal(set.json.version, 1);
    assert.deepEqual(set.json.availability, ANA_TUESDAY.availability);
    const stale = await s.call('PUT', '/staff/user-ana/hours', { ...ANA_TUESDAY, expectedVersion: 7 });
    assert.equal(stale.status, 409);
    const next = await s.call('PUT', '/staff/user-ana/hours', { ...ANA_TUESDAY, expectedVersion: 1 });
    assert.equal(next.json.version, 2);
    // The hours now shape bookings made through the routes.
    const evening = await s.call('POST', '/bookings', {
      calendarId: 1, startsAt: EVENING, endsAt: plusMinutes(EVENING, 60), staffUserId: 'user-ana',
      metadata: { customer_name: 'Sam', customer_email: 'sam@example.com' },
    });
    assert.equal(evening.status, 422);
    assert.equal((await s.call('DELETE', '/staff/user-ana/hours')).status, 204);
    assert.equal((await s.call('DELETE', '/staff/user-ana/hours')).status, 404);
  } finally {
    await s.close();
  }
});

test('HTTP: time off is added, listed with bookings it covers, and removed', async () => {
  const s = await startHttp();
  try {
    const booked = await s.call('POST', '/bookings', {
      calendarId: 1, startsAt: NOON, endsAt: plusMinutes(NOON, 60), staffUserId: 'user-ana',
      metadata: { customer_name: 'Sam', customer_email: 'sam@example.com' },
    });
    assert.equal(booked.status, 201, JSON.stringify(booked.json));
    const added = await s.call('POST', '/staff/user-ana/time-off', {
      startsAt: '2026-12-15T00:00:00.000Z', endsAt: '2026-12-15T06:00:00.000Z', reason: 'Sick day',
    });
    assert.equal(added.status, 201, JSON.stringify(added.json));
    assert.deepEqual(added.json.overlappingBookingIds, [booked.json.id]);
    assert.equal(added.json.timeOff.reason, 'Sick day');
    const list = await s.call('GET', `/staff/user-ana/time-off?from=${encodeURIComponent(DAY.from)}&to=${encodeURIComponent(DAY.to)}`);
    assert.equal(list.status, 200);
    assert.equal(list.json.data.length, 1);
    const id = added.json.timeOff.id;
    assert.equal((await s.call('DELETE', `/staff/user-ben/time-off/${id}`)).status, 404);
    assert.equal((await s.call('DELETE', `/staff/user-ana/time-off/${id}`)).status, 204);
    assert.equal((await s.call('DELETE', `/staff/user-ana/time-off/${id}`)).status, 404);
  } finally {
    await s.close();
  }
});

test('HTTP: staff hours routes refuse bad input, other companies\' staff and non-managers', async () => {
  const s = await startHttp();
  try {
    assert.equal((await s.call('PUT', '/staff/user-ana/hours', { ...ANA_TUESDAY, companyId: CO_B })).status, 400);
    assert.equal((await s.call('PUT', '/staff/user-ana/hours', {
      timezone: 'Australia/Melbourne', availability: { tuesday: { enabled: true, start: '9am', end: '17:00' } },
    })).status, 400);
    assert.equal((await s.call('PUT', '/staff/user-ana/hours', {
      timezone: 'Australia/Melbourne', availability: { funday: { enabled: true, start: '09:00', end: '17:00' } },
    })).status, 400);
    assert.equal((await s.call('PUT', '/staff/user-zoe/hours', ANA_TUESDAY)).status, 422);
    assert.equal((await s.call('PUT', '/staff/bad%20id/hours', ANA_TUESDAY)).status, 400);
    assert.equal((await s.call('POST', '/staff/user-ana/time-off', { startsAt: NOON, endsAt: NOON })).status, 400);
    assert.equal((await s.call('GET', '/staff/user-ana/time-off')).status, 400);
  } finally {
    await s.close();
  }
  const agent = await startHttp('agent');
  try {
    assert.equal((await agent.call('GET', '/staff/user-ana/hours')).status, 403);
    assert.equal((await agent.call('PUT', '/staff/user-ana/hours', ANA_TUESDAY)).status, 403);
    assert.equal((await agent.call('POST', '/staff/user-ana/time-off', { startsAt: NOON, endsAt: plusMinutes(NOON, 60) })).status, 403);
  } finally {
    await agent.close();
  }
});
