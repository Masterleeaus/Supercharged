// Migration 0044 (issue #630): the booking tables and the Scheduled booking fields, on real PostgreSQL.
// Runs only against the disposable database built by scripts/tenant-postgres-prepare.mjs (CI job tenant-postgres).
// Covers: chatbot_booking_calendars, chatbot_appointments, chatbot_booking_reminders, chatbot_booking_settings,
// chatbot_booking_requests and chatbot_booking_holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { A, B, enabled, insertUsers } from './tenant-postgres-support.mjs';

const TABLES = [
  'chatbot_booking_requests', 'chatbot_booking_holds', 'chatbot_booking_reminders',
  'chatbot_appointments', 'chatbot_booking_settings', 'chatbot_booking_calendars',
];
const STAFF = 'booking-staff-1';
const KEY = 'create:abc12345';
const HASH = 'a'.repeat(64);

async function setup() {
  const pool = new pg.Pool({ connectionString: process.env.TENANT_PG_INTEGRATION_URL, max: 4 });
  await pool.query(`TRUNCATE ${TABLES.join(', ')} CASCADE`);
  await pool.query('DELETE FROM users WHERE id = $1', [STAFF]);
  await insertUsers(pool, [{ id: STAFF }]);
  return { pool, close: () => pool.end() };
}

async function calendar(pool, company) {
  const { rows } = await pool.query(
    `INSERT INTO chatbot_booking_calendars (company_id, name, timezone) VALUES ($1, 'Main', 'Australia/Melbourne') RETURNING id`,
    [company],
  );
  return rows[0].id;
}

async function appointment(pool, company, calendarId, start, end, extra = {}) {
  const cols = ['company_id', 'calendar_id', 'customer_name', 'starts_at', 'ends_at', 'blocked_range'];
  const vals = [company, calendarId, 'Pat', start, end, `[${start},${end})`];
  for (const [k, v] of Object.entries(extra)) { cols.push(k); vals.push(v); }
  const { rows } = await pool.query(
    `INSERT INTO chatbot_appointments (${cols.join(', ')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id, version`,
    vals,
  );
  return rows[0];
}

/** Runs fn as desk_app inside a transaction scoped to one company, as withTenant() does. */
async function asTenant(pool, company, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL ROLE desk_app');
    await c.query(`SELECT set_config('app.company_id', $1, true)`, [company]);
    return await fn(c);
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
}

async function rejects(promise, code) {
  await assert.rejects(promise, (e) => e.code === code, `expected SQLSTATE ${code}`);
}

test('0044: two confirmed bookings on one calendar cannot overlap, and a cancelled one does not block', { skip: !enabled }, async () => {
  const f = await setup();
  try {
    const cal = await calendar(f.pool, A);
    const first = await appointment(f.pool, A, cal, '2026-12-20T00:00:00Z', '2026-12-20T01:00:00Z');
    await rejects(appointment(f.pool, A, cal, '2026-12-20T00:30:00Z', '2026-12-20T01:30:00Z'), '23P01');
    await f.pool.query(`UPDATE chatbot_appointments SET status = 'cancelled', cancelled_by = 'customer', cancelled_at = now() WHERE id = $1`, [first.id]);
    await appointment(f.pool, A, cal, '2026-12-20T00:30:00Z', '2026-12-20T01:30:00Z');
  } finally {
    await f.close();
  }
});

test('0044: new booking fields start at version 1 and keep their rules', { skip: !enabled }, async () => {
  const f = await setup();
  try {
    const cal = await calendar(f.pool, A);
    const row = await appointment(f.pool, A, cal, '2026-12-21T00:00:00Z', '2026-12-21T01:00:00Z', {
      staff_user_id: STAFF, price_cents: 12000, currency: 'AUD',
    });
    assert.equal(row.version, 1);
    // Price and currency go together, cents are not negative, currency is three capitals.
    await rejects(appointment(f.pool, A, cal, '2026-12-22T00:00:00Z', '2026-12-22T01:00:00Z', { price_cents: 100 }), '23514');
    await rejects(appointment(f.pool, A, cal, '2026-12-22T00:00:00Z', '2026-12-22T01:00:00Z', { price_cents: -1, currency: 'AUD' }), '23514');
    await rejects(appointment(f.pool, A, cal, '2026-12-22T00:00:00Z', '2026-12-22T01:00:00Z', { price_cents: 1, currency: 'aud' }), '23514');
    // Only a cancelled booking may say who cancelled it.
    await rejects(f.pool.query(`UPDATE chatbot_appointments SET cancelled_by = 'owner' WHERE id = $1`, [row.id]), '23514');
    await rejects(f.pool.query(`UPDATE chatbot_appointments SET status = 'cancelled', cancelled_by = 'robot' WHERE id = $1`, [row.id]), '23514');
    // A staff member that is not a user is refused; a deleted staff member leaves the booking in place.
    await rejects(appointment(f.pool, A, cal, '2026-12-23T00:00:00Z', '2026-12-23T01:00:00Z', { staff_user_id: 'nobody' }), '23503');
    await f.pool.query('DELETE FROM users WHERE id = $1', [STAFF]);
    const { rows } = await f.pool.query('SELECT staff_user_id FROM chatbot_appointments WHERE id = $1', [row.id]);
    assert.equal(rows[0].staff_user_id, null);
  } finally {
    await f.close();
  }
});

test('0044: the repeat-request ledger keeps one row per company, operation, actor and key', { skip: !enabled }, async () => {
  const f = await setup();
  try {
    const calA = await calendar(f.pool, A);
    const calB = await calendar(f.pool, B);
    const a = await appointment(f.pool, A, calA, '2026-12-24T00:00:00Z', '2026-12-24T01:00:00Z');
    const b = await appointment(f.pool, B, calB, '2026-12-24T00:00:00Z', '2026-12-24T01:00:00Z');
    const insert = (company, op, actor, key, apptId, hash = HASH) => f.pool.query(
      `INSERT INTO chatbot_booking_requests (company_id, operation, actor, idempotency_key, request_hash, appointment_id)
       VALUES ($1, $2, $3, $4, $5, $6)`, [company, op, actor, key, hash, apptId]);
    await insert(A, 'create', 'customer:1', KEY, a.id);
    await rejects(insert(A, 'create', 'customer:1', KEY, a.id), '23505');
    // Same key in another company, another operation or for another actor is a separate entry.
    await insert(B, 'create', 'customer:1', KEY, b.id);
    await insert(A, 'cancel', 'customer:1', KEY, a.id);
    await insert(A, 'create', 'customer:2', KEY, a.id);
    // Bad key, bad hash, unknown operation, and a booking from another company are refused.
    await rejects(insert(A, 'create', 'customer:3', 'short', a.id), '23514');
    await rejects(insert(A, 'create', 'customer:3', KEY, a.id, 'Z'.repeat(64)), '23514');
    await rejects(insert(A, 'refund', 'customer:3', KEY, a.id), '23514');
    await rejects(insert(A, 'create', 'customer:3', KEY, b.id), '23503');
  } finally {
    await f.close();
  }
});

test('0044: a hold lasts between 60 and 1800 seconds and must sit on its own company calendar', { skip: !enabled }, async () => {
  const f = await setup();
  try {
    const calA = await calendar(f.pool, A);
    const calB = await calendar(f.pool, B);
    const hold = (company, cal, seconds) => f.pool.query(
      `INSERT INTO chatbot_booking_holds (company_id, calendar_id, starts_at, ends_at, expires_at)
       VALUES ($1, $2, '2026-12-25T00:00:00Z', '2026-12-25T01:00:00Z', now() + make_interval(secs => $3))`,
      [company, cal, seconds]);
    await hold(A, calA, 600);
    await rejects(hold(A, calA, 30), '23514');
    await rejects(hold(A, calA, 3600), '23514');
    await rejects(hold(A, calB, 600), '23503');
  } finally {
    await f.close();
  }
});

test('0044: desk_app sees and writes only its own company booking rows', { skip: !enabled }, async () => {
  const f = await setup();
  try {
    const calA = await calendar(f.pool, A);
    const calB = await calendar(f.pool, B);
    const a = await appointment(f.pool, A, calA, '2026-12-26T00:00:00Z', '2026-12-26T01:00:00Z');
    await appointment(f.pool, B, calB, '2026-12-26T00:00:00Z', '2026-12-26T01:00:00Z');
    await f.pool.query(
      `INSERT INTO chatbot_booking_requests (company_id, operation, actor, idempotency_key, request_hash, appointment_id)
       VALUES ($1, 'create', 'customer:1', $2, $3, $4)`, [A, KEY, HASH, a.id]);
    const seen = await asTenant(f.pool, A, async (c) => {
      const out = {};
      for (const t of TABLES) {
        const { rows } = await c.query(`SELECT DISTINCT company_id::text AS company FROM ${t}`);
        out[t] = rows.map((r) => r.company);
      }
      return out;
    });
    assert.deepEqual(seen.chatbot_appointments, [A]);
    assert.deepEqual(seen.chatbot_booking_calendars, [A]);
    assert.deepEqual(seen.chatbot_booking_requests, [A]);
    // Writing a row for company B from company A's session is refused by the policy.
    await rejects(asTenant(f.pool, A, (c) => c.query(
      `INSERT INTO chatbot_booking_calendars (company_id, name) VALUES ($1, 'Sneaky')`, [B])), '42501');
    // A company A session can create its own calendar (needs the calendar_number sequence).
    await asTenant(f.pool, A, (c) => c.query(`INSERT INTO chatbot_booking_calendars (company_id, name) VALUES ($1, 'Own')`, [A]));
    // No company setting means no rows.
    const none = await asTenant(f.pool, '', (c) => c.query('SELECT count(*)::int AS n FROM chatbot_appointments'));
    assert.equal(none.rows[0].n, 0);
  } finally {
    await f.close();
  }
});

test('0044: applying the migration a second time changes nothing', { skip: !enabled }, async () => {
  const f = await setup();
  try {
    const sql = readFileSync(new URL('../../migrations/0044_chatbot_booking_tables.sql', import.meta.url), 'utf8');
    await f.pool.query(sql);
    const { rows } = await f.pool.query(
      `SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'chatbot_appointments_no_overlap'`);
    assert.equal(rows[0].n, 1);
  } finally {
    await f.close();
  }
});
