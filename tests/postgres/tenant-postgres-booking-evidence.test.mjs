// Issue #630: real-PostgreSQL evidence for the booking service on the Drizzle storage (migrations 0052, 0053, 0055).
// Runs only against the disposable database built by scripts/tenant-postgres-prepare.mjs (CI job tenant-postgres).
// Covers four cases: concurrent creates for one slot make one booking; a repeated Idempotency-Key returns the same
// booking; a stale expectedVersion reschedule or cancel is refused; a Melbourne DST-gap reschedule is refused.
// Each test makes its own calendar and counts rows by that calendar id, so it does not depend on other files' rows.
// Never runs TRUNCATE: other tenant-postgres files share these tables, so this file only adds and counts its own rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { A, enabled } from './tenant-postgres-support.mjs';
import { createBookingService } from '../../server/modules/chatbot/bookings/booking-service.ts';
import { createDrizzleBookingStorage } from '../../server/modules/chatbot/bookings/drizzle-booking-storage.ts';

const NOW = new Date('2026-12-14T00:00:00Z');
const DST_NOW = new Date('2026-10-01T00:00:00Z');
const EVERY_DAY = Object.fromEntries(
  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => [
    d,
    { enabled: true, start: '00:00', end: '23:59' },
  ]),
);
const MELBOURNE = 'Australia/Melbourne';
// Dec 2026 slot: 11:00 AEDT in Melbourne.
const T1 = '2026-12-20T00:00:00Z';
const T2 = '2026-12-20T01:00:00Z';
const T3 = '2026-12-20T02:00:00Z';

const body = (calendarId, start, end) => ({
  calendar_id: calendarId, customer_name: 'Sam', customer_email: 'sam@example.com', starts_at: start, ends_at: end,
});

async function setup(clock = NOW) {
  const pool = new pg.Pool({ connectionString: process.env.TENANT_PG_INTEGRATION_URL, max: 6 });
  const storage = createDrizzleBookingStorage({ db: drizzle(pool), now: () => clock });
  const service = createBookingService({ storage, now: () => clock, enabled: true });
  return { pool, service, close: () => pool.end() };
}

async function calendar(service, name) {
  return service.createCalendar(A, {
    name: `${name} ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timezone: MELBOURNE,
    availability: EVERY_DAY,
    buffer_minutes: 0,
  });
}

async function countBookings(pool, calendarId) {
  const { rows } = await pool.query(
    'SELECT count(*)::int AS n FROM chatbot_appointments WHERE company_id = $1 AND calendar_id = $2',
    [A, calendarId]);
  return rows[0].n;
}

async function rowOf(pool, id) {
  const { rows } = await pool.query(
    'SELECT status, version, starts_at, ends_at FROM chatbot_appointments WHERE id = $1', [id]);
  return rows[0];
}

async function assertStatus(promise, status) {
  await assert.rejects(promise, (e) => e.status === status, `expected status ${status}`);
}

test('#630 concurrency: four concurrent creates for one slot with different keys make exactly one booking', { skip: !enabled }, async () => {
  const f = await setup();
  try {
    const cal = await calendar(f.service, 'Race');
    const attempts = await Promise.allSettled(
      ['evid-race-0001-a', 'evid-race-0001-b', 'evid-race-0001-c', 'evid-race-0001-d'].map((key) =>
        f.service.book(A, body(cal.id, T1, T2), { idempotencyKey: key, actor: 'user:race' })),
    );
    const won = attempts.filter((a) => a.status === 'fulfilled');
    const lost = attempts.filter((a) => a.status === 'rejected');
    assert.equal(won.length, 1, 'exactly one create wins the slot');
    assert.equal(lost.length, 3);
    for (const a of lost) assert.equal(a.reason.status, 409, 'losers are refused as a slot conflict');
    assert.equal(await countBookings(f.pool, cal.id), 1);
  } finally {
    await f.close();
  }
});

test('#630 idempotency: a repeated Idempotency-Key returns the same booking, sequentially and concurrently', { skip: !enabled }, async () => {
  const f = await setup();
  try {
    const cal = await calendar(f.service, 'Repeat');
    const opts = { idempotencyKey: 'evid-repeat-0001-a', actor: 'user:repeat' };
    const first = await f.service.book(A, body(cal.id, T1, T2), opts);
    const again = await f.service.book(A, body(cal.id, T1, T2), opts);
    assert.equal(again.id, first.id, 'sequential retry returns the first booking');
    const [x, y] = await Promise.all([
      f.service.book(A, body(cal.id, T1, T2), opts),
      f.service.book(A, body(cal.id, T1, T2), opts),
    ]);
    assert.equal(x.id, first.id);
    assert.equal(y.id, first.id, 'concurrent retries return the first booking');
    assert.equal(first.version, 1);
    assert.equal(await countBookings(f.pool, cal.id), 1);
    const { rows } = await f.pool.query(
      'SELECT count(*)::int AS n FROM chatbot_booking_requests WHERE company_id = $1 AND idempotency_key = $2',
      [A, opts.idempotencyKey]);
    assert.equal(rows[0].n, 1, 'one ledger row for the key');
  } finally {
    await f.close();
  }
});

test('#630 stale version: a reschedule or cancel with an old expectedVersion is refused and changes nothing', { skip: !enabled }, async () => {
  const f = await setup();
  try {
    const cal = await calendar(f.service, 'Stale');
    const booked = await f.service.book(A, body(cal.id, T1, T2));
    const moved = await f.service.reschedule(A, booked.id, { starts_at: T2, ends_at: T3 }, { expectedVersion: 1 });
    assert.equal(moved.version, 2);

    await assertStatus(
      f.service.reschedule(A, booked.id, { starts_at: T1, ends_at: T2 }, { expectedVersion: 1 }), 409);
    await assertStatus(f.service.cancel(A, booked.id, 'stale', { by: 'customer', expectedVersion: 1 }), 409);

    const row = await rowOf(f.pool, booked.id);
    assert.equal(row.status, 'confirmed');
    assert.equal(row.version, 2);
    assert.equal(new Date(row.starts_at).getTime(), Date.parse(T2));
  } finally {
    await f.close();
  }
});

test('#630 stale version: two concurrent reschedules from the same version - only one applies', { skip: !enabled }, async () => {
  const f = await setup();
  try {
    const cal = await calendar(f.service, 'StaleRace');
    const booked = await f.service.book(A, body(cal.id, T1, T2));
    const results = await Promise.allSettled([
      f.service.reschedule(A, booked.id, { starts_at: T2, ends_at: T3 }, { expectedVersion: 1 }),
      f.service.reschedule(A, booked.id, { starts_at: T2, ends_at: T3 }, { expectedVersion: 1, idempotencyKey: 'evid-stale-0001-b', actor: 'user:stale' }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    assert.equal(ok, 1, 'one reschedule from version 1 applies');
    const row = await rowOf(f.pool, booked.id);
    assert.equal(row.version, 2, 'the version moves once');
  } finally {
    await f.close();
  }
});

test('#630 DST gap: a Melbourne reschedule into the 2026-10-04 02:xx gap is refused and changes nothing', { skip: !enabled }, async () => {
  const f = await setup(DST_NOW);
  try {
    // Melbourne clocks jump from 02:00 AEST to 03:00 AEDT on 2026-10-04, so 02:30 local does not exist that day.
    const cal = await calendar(f.service, 'DST');
    const booked = await f.service.book(A, body(cal.id, '2026-10-03T00:00:00Z', '2026-10-03T01:00:00Z'));
    await assertStatus(f.service.reschedule(A, booked.id, { local_start: '2026-10-04T02:30' }, { expectedVersion: 1 }), 422);
    const row = await rowOf(f.pool, booked.id);
    assert.equal(row.version, 1);
    assert.equal(new Date(row.starts_at).toISOString(), '2026-10-03T00:00:00.000Z');
    assert.equal(new Date(row.ends_at).toISOString(), '2026-10-03T01:00:00.000Z');
  } finally {
    await f.close();
  }
});

test('#630 DST control: a Melbourne reschedule to a real local time after the gap is accepted', { skip: !enabled }, async () => {
  const f = await setup(DST_NOW);
  try {
    const cal = await calendar(f.service, 'DSTControl');
    const booked = await f.service.book(A, body(cal.id, '2026-10-03T00:00:00Z', '2026-10-03T01:00:00Z'));
    const moved = await f.service.reschedule(A, booked.id, { local_start: '2026-10-04T03:30' }, { expectedVersion: 1 });
    assert.equal(moved.version, 2);
    // 03:30 AEDT (+11) on 2026-10-04 is 16:30Z on 2026-10-03; the length of one hour is kept.
    assert.equal(new Date(moved.startsAt ?? moved.starts_at).toISOString(), '2026-10-03T16:30:00.000Z');
  } finally {
    await f.close();
  }
});
