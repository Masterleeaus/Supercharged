// Reschedule operation for chatbot bookings (#630), with rules from the Scheduled donor.
// Run: node --test --experimental-transform-types tests/modules/chatbot-booking-reschedule.test.mjs
// No database, no network. Storage is the in-memory implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBookingService,
  createMemoryBookingStorage,
  BookingValidationError,
} from '../../server/modules/chatbot/bookings/index.ts';

const CO_A = '11111111-1111-4111-8111-111111111111';
const CO_B = '22222222-2222-4222-8222-222222222222';
const MEL = 'Australia/Melbourne';
// Monday 14 Dec 2026, 11:00 in Melbourne (daylight time, UTC+11).
const NOW = new Date('2026-12-14T00:00:00Z');

const WEEKDAYS_9_TO_5 = Object.fromEntries(
  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => [
    d,
    { enabled: !['saturday', 'sunday'].includes(d), start: '09:00', end: '17:00' },
  ]),
);
const EVERY_DAY = Object.fromEntries(
  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => [
    d,
    { enabled: true, start: '00:00', end: '23:59' },
  ]),
);

function harness({ now = NOW, enabled = true } = {}) {
  const storage = createMemoryBookingStorage();
  const emitted = [];
  const events = { emit: async (companyId, event) => void emitted.push({ companyId, event }) };
  const service = createBookingService({ storage, now: () => now, enabled, events });
  return { storage, service, emitted };
}

async function calendar(service, companyId = CO_A, overrides = {}) {
  return service.createCalendar(companyId, {
    name: 'Front desk',
    timezone: MEL,
    availability: WEEKDAYS_9_TO_5,
    buffer_minutes: 0,
    ...overrides,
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

// Tuesday 15 Dec 2026 in Melbourne.
const TUE_10 = '2026-12-14T23:00:00.000Z';
const TUE_12 = '2026-12-15T01:00:00.000Z';
const TUE_13 = '2026-12-15T02:00:00.000Z';

test('local_start moves the booking in the calendar timezone and keeps its length', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, TUE_10, 90));
  const moved = await h.service.reschedule(CO_A, booked.id, { local_start: '2026-12-15T13:00' });
  assert.equal(moved.id, booked.id);
  assert.equal(moved.status, 'confirmed');
  assert.equal(moved.startsAt.toISOString(), TUE_13);
  assert.equal(moved.endsAt.getTime() - moved.startsAt.getTime(), 90 * 60_000);
  const event = h.emitted.at(-1).event;
  assert.equal(event.event, 'appointment.rescheduled');
  assert.equal(event.payload.previous_starts_at, TUE_10);
  assert.equal(event.payload.starts_at, TUE_13);
});

test('starts_at and ends_at can change the length', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, TUE_10));
  const moved = await h.service.reschedule(CO_A, booked.id, {
    starts_at: '2026-12-15T12:00:00+11:00',
    ends_at: '2026-12-15T12:30:00+11:00',
  });
  assert.equal(moved.startsAt.toISOString(), TUE_12);
  assert.equal(moved.endsAt.getTime() - moved.startsAt.getTime(), 30 * 60_000);
});

test('a booking may move into a slot that overlaps only its own old time', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const booked = await h.service.book(CO_A, body(cal.id, TUE_10, 60));
  const moved = await h.service.reschedule(CO_A, booked.id, { local_start: '2026-12-15T10:30' });
  assert.equal(moved.startsAt.toISOString(), '2026-12-14T23:30:00.000Z');
});

test('moving into another confirmed booking is refused with 409, and nothing changes', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const a = await h.service.book(CO_A, body(cal.id, TUE_10));
  await h.service.book(CO_A, body(cal.id, TUE_12));
  await assert.rejects(h.service.reschedule(CO_A, a.id, { local_start: '2026-12-15T12:30' }), (e) => e.status === 409);
  const again = await h.storage.findAppointment(CO_A, a.id);
  assert.equal(again.startsAt.toISOString(), TUE_10);
});

test('the calendar buffer applies to the new time', async () => {
  const h = harness();
  const cal = await calendar(h.service, CO_A, { buffer_minutes: 30 });
  const a = await h.service.book(CO_A, body(cal.id, TUE_10));
  await h.service.book(CO_A, body(cal.id, TUE_13));
  // 11:45 to 12:45 leaves only 15 minutes before the 13:00 booking.
  await assert.rejects(h.service.reschedule(CO_A, a.id, { local_start: '2026-12-15T11:45' }), (e) => e.status === 409);
  const moved = await h.service.reschedule(CO_A, a.id, { local_start: '2026-12-15T11:30' });
  assert.equal(moved.startsAt.toISOString(), '2026-12-15T00:30:00.000Z');
});

test('past, too far ahead and outside working hours are refused with 422', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const a = await h.service.book(CO_A, body(cal.id, TUE_10));
  await assert.rejects(h.service.reschedule(CO_A, a.id, { local_start: '2026-12-14T09:00' }), /future/);
  await assert.rejects(h.service.reschedule(CO_A, a.id, { local_start: '2027-12-16T10:00' }), /366 days/);
  await assert.rejects(h.service.reschedule(CO_A, a.id, { local_start: '2026-12-15T16:30' }), (e) => e.status === 422 && /working hours/.test(e.message));
  await assert.rejects(h.service.reschedule(CO_A, a.id, { local_start: '2026-12-19T10:00' }), /working hours/); // Saturday
});

test('cancelled and waitlisted bookings cannot be rescheduled', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const a = await h.service.book(CO_A, body(cal.id, TUE_10));
  await h.service.cancel(CO_A, a.id);
  await assert.rejects(h.service.reschedule(CO_A, a.id, { local_start: '2026-12-15T13:00' }), (e) => e.status === 409);
  const w = await h.service.waitlist(CO_A, body(cal.id, TUE_12));
  await assert.rejects(h.service.reschedule(CO_A, w.id, { local_start: '2026-12-15T13:00' }), (e) => e.status === 409);
});

test('a local start inside a daylight saving change is refused, never guessed', async () => {
  const h = harness({ now: new Date('2026-09-01T00:00:00Z') });
  const cal = await calendar(h.service, CO_A, { availability: EVERY_DAY });
  const a = await h.service.book(CO_A, body(cal.id, '2026-10-02T23:00:00Z'));
  // 02:30 on Sunday 4 Oct 2026 does not exist in Melbourne; 02:30 on Sunday 5 Apr 2027 happens twice.
  await assert.rejects(h.service.reschedule(CO_A, a.id, { local_start: '2026-10-04T02:30' }), (e) => e instanceof BookingValidationError && /does not exist/.test(e.message));
  await assert.rejects(h.service.reschedule(CO_A, a.id, { local_start: '2027-04-04T02:30' }), /happens twice/);
  const moved = await h.service.reschedule(CO_A, a.id, { local_start: '2026-10-04T03:00' });
  assert.equal(moved.startsAt.toISOString(), '2026-10-03T16:00:00.000Z');
});

test('another company cannot reschedule the booking', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const a = await h.service.book(CO_A, body(cal.id, TUE_10));
  await assert.rejects(h.service.reschedule(CO_B, a.id, { local_start: '2026-12-15T13:00' }), (e) => e.status === 404);
  assert.equal((await h.storage.findAppointment(CO_A, a.id)).startsAt.toISOString(), TUE_10);
});

test('two bookings racing for one free slot: one moves, the other gets 409', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const a = await h.service.book(CO_A, body(cal.id, TUE_10));
  const b = await h.service.book(CO_A, body(cal.id, TUE_12));
  const results = await Promise.allSettled([
    h.service.reschedule(CO_A, a.id, { local_start: '2026-12-15T15:00' }),
    h.service.reschedule(CO_A, b.id, { local_start: '2026-12-15T15:00' }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected' && r.reason.status === 409).length, 1);
});

test('storage refuses a move when the row changed since it was read', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const a = await h.service.book(CO_A, body(cal.id, TUE_10));
  const guard = { calendarId: cal.id, startsAt: new Date(TUE_13), endsAt: new Date('2026-12-15T03:00:00Z'), bufferMs: 0 };
  const stale = await h.storage.rescheduleAppointment(
    CO_A,
    a.id,
    { expectedStartsAt: new Date(TUE_12), startsAt: guard.startsAt, endsAt: guard.endsAt, guard },
    NOW,
  );
  assert.deepEqual(stale, { ok: false, reason: 'stale' });
  const missing = await h.storage.rescheduleAppointment(CO_A, 'nope', { expectedStartsAt: new Date(TUE_10), startsAt: guard.startsAt, endsAt: guard.endsAt, guard }, NOW);
  assert.deepEqual(missing, { ok: false, reason: 'not_found' });
});

test('the body must be one form: local_start, or starts_at and ends_at', async () => {
  const h = harness();
  const cal = await calendar(h.service);
  const a = await h.service.book(CO_A, body(cal.id, TUE_10));
  for (const bad of [
    {},
    { local_start: '2026-12-15T13:00', starts_at: '2026-12-15T13:00:00+11:00' },
    { local_start: '2026-12-15T13:00', status: 'cancelled' },
    { starts_at: '2026-12-15T13:00:00+11:00' },
    { starts_at: '2026-12-15T13:00', ends_at: '2026-12-15T14:00' },
    { local_start: 1300 },
    'tomorrow',
  ]) {
    await assert.rejects(h.service.reschedule(CO_A, a.id, bad), BookingValidationError, JSON.stringify(bad));
  }
});

test('with the flag off, reschedule returns 503', async () => {
  const h = harness({ enabled: false });
  await assert.rejects(h.service.reschedule(CO_A, 'any', { local_start: '2026-12-15T13:00' }), (e) => e.status === 503);
});
