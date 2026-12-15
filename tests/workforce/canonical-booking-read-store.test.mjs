/**
 * Operations booking reads on canonical records (#489): chatbot_appointments through withTenant.
 * Pure: a fake tenant pool records every query, so this runs without installed packages or a database.
 * The disposable PostgreSQL test (tests/postgres/tenant-postgres-canonical-booking-reads.test.mjs) runs the real SQL.
 * Run: node --test --experimental-transform-types tests/workforce/canonical-booking-read-store.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  createCanonicalBookingReads, listCanonicalBookings, getCanonicalBooking, CanonicalBookingReadError,
} = await import('../../server/workforce/tools/canonical-booking-read-store.ts');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const BK = 'b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0';

function bookingDb(over = {}) {
  return {
    tenant: A, company_id: A, id: BK, customer_name: 'Synthetic', local_date: '2026-12-16', local_time: '09:30',
    duration_minutes: 90, service_name: 'Cleaning', status: 'confirmed', ...over,
  };
}

function fakeDb(rows) {
  const calls = [];
  return {
    calls,
    async query(text, values = []) {
      calls.push({ text, values });
      return { rows };
    },
  };
}

function fakePool(rows) {
  const log = [];
  let released = 0;
  return {
    log,
    get released() { return released; },
    async connect() {
      return {
        async query(text, values = []) {
          log.push({ text, values });
          return { rows: /chatbot_appointments/.test(text) ? rows : [] };
        },
        release() { released += 1; },
      };
    },
  };
}

test('booking list reads canonical chatbot_appointments pinned to the company, in calendar-local time', async () => {
  const db = fakeDb([bookingDb()]);
  const rows = await listCanonicalBookings(db, A, { limit: 51 });
  assert.equal(db.calls.length, 1);
  const { text, values } = db.calls[0];
  assert.match(text, /FROM public\.chatbot_appointments a/);
  assert.match(text, /JOIN public\.chatbot_booking_calendars cal ON cal\.company_id=a\.company_id AND cal\.id=a\.calendar_id/);
  assert.match(text, /LEFT JOIN public\.business_services s ON s\.company_id=a\.company_id AND s\.id=a\.service_id/);
  assert.match(text, /a\.company_id=\$1::uuid AND a\.company_id=nullif\(current_setting\('app\.company_id',true\),''\)::uuid/);
  assert.match(text, /a\.starts_at AT TIME ZONE cal\.timezone/);
  assert.doesNotMatch(text, /customer_email|customer_phone|chatbot_booking_requests|FROM (public\.)?appointments\b/);
  assert.match(text, /ORDER BY a\.starts_at, a\.id LIMIT \$2$/);
  assert.deepEqual(values, [A, 51]);
  assert.deepEqual(rows, [{
    companyId: A, id: BK, contactName: 'Synthetic', appointmentDate: '2026-12-16', appointmentTime: '09:30',
    duration: 90, serviceName: 'Cleaning', status: 'confirmed',
  }]);
});

test('filters are bound parameters: status, and calendar-local from and to dates', async () => {
  const db = fakeDb([]);
  await listCanonicalBookings(db, A, { status: 'waitlisted', fromDate: '2026-12-01', toDate: '2026-12-31', limit: 5 });
  const { text, values } = db.calls[0];
  assert.match(text, /AND a\.status=\$2 AND \(a\.starts_at AT TIME ZONE cal\.timezone\)::date >= \$3::date AND \(a\.starts_at AT TIME ZONE cal\.timezone\)::date <= \$4::date /);
  assert.deepEqual(values, [A, 'waitlisted', '2026-12-01', '2026-12-31', 5]);

  await assert.rejects(listCanonicalBookings(fakeDb([]), A, { status: 'pending', limit: 5 }), /use confirmed, waitlisted or cancelled/);
  await assert.rejects(listCanonicalBookings(fakeDb([]), A, { status: "confirmed' OR 1=1", limit: 5 }), CanonicalBookingReadError);
  await assert.rejects(listCanonicalBookings(fakeDb([]), A, { fromDate: '16/12/2026', limit: 5 }), /Invalid booking date/);
  await assert.rejects(listCanonicalBookings(fakeDb([]), A, { limit: 0 }), CanonicalBookingReadError);
  await assert.rejects(listCanonicalBookings(fakeDb([]), A, { limit: 52 }), CanonicalBookingReadError);
});

test('a row from another company, read outside the pinned tenant, or malformed, is refused', async () => {
  await assert.rejects(listCanonicalBookings(fakeDb([bookingDb({ company_id: B })]), A, { limit: 5 }), /scope mismatch/);
  await assert.rejects(listCanonicalBookings(fakeDb([bookingDb({ tenant: '' })]), A, { limit: 5 }), /scope mismatch/);
  await assert.rejects(listCanonicalBookings(fakeDb([bookingDb({ status: 'mystery' })]), A, { limit: 5 }), /Unknown booking status/);
  await assert.rejects(listCanonicalBookings(fakeDb([bookingDb({ local_time: '9:30am' })]), A, { limit: 5 }), /Invalid booking time/);
  await assert.rejects(listCanonicalBookings(fakeDb([bookingDb({ duration_minutes: 0 })]), A, { limit: 5 }), /Invalid booking length/);
});

test('a booking without a linked service has no service name', async () => {
  const rows = await listCanonicalBookings(fakeDb([bookingDb({ service_name: null })]), A, { limit: 5 });
  assert.equal(rows[0].serviceName, null);
});

test('booking get takes only a safe id and returns null when absent', async () => {
  const none = fakeDb([]);
  assert.equal(await getCanonicalBooking(none, A, "x' OR 1=1"), null);
  assert.equal(await getCanonicalBooking(none, A, ''), null);
  assert.equal(none.calls.length, 0);
  const one = fakeDb([bookingDb()]);
  assert.equal((await getCanonicalBooking(one, A, BK)).id, BK);
  assert.deepEqual(one.calls[0].values, [A, BK]);
  assert.match(one.calls[0].text, /AND a\.id=\$2$/);
  assert.equal(await getCanonicalBooking(fakeDb([]), A, BK), null);
  await assert.rejects(getCanonicalBooking(fakeDb([bookingDb(), bookingDb()]), A, BK), /more than one/);
});

test('each booking read runs in its own tenant transaction on the restricted role', async () => {
  const pool = fakePool([bookingDb()]);
  const reads = createCanonicalBookingReads({ pool, appRole: 'desk_app' });
  await reads.listBookings(A, { limit: 5 });
  await reads.getBooking(A, BK);
  const texts = pool.log.map((q) => q.text);
  assert.equal(texts.filter((t) => t === 'BEGIN').length, 2);
  assert.equal(texts.filter((t) => t === 'COMMIT').length, 2);
  assert.equal(texts.filter((t) => t === 'SET LOCAL ROLE "desk_app"').length, 2);
  assert.deepEqual(pool.log.filter((q) => /set_config/.test(q.text)).map((q) => q.values), [['app.company_id', A], ['app.company_id', A]]);
  assert.equal(pool.released, 2);
});

test('a refused row rolls back; a bad company id never reaches the pool; construction checks the pool', async () => {
  const pool = fakePool([bookingDb({ company_id: B })]);
  const reads = createCanonicalBookingReads({ pool });
  await assert.rejects(reads.listBookings(A, { limit: 5 }), /scope mismatch/);
  assert.ok(pool.log.some((q) => q.text === 'ROLLBACK'));
  assert.equal(pool.released, 1);
  await assert.rejects(reads.listBookings('not-a-company', { limit: 5 }));
  assert.equal(pool.released, 1);
  assert.throws(() => createCanonicalBookingReads({ pool: {} }), /pool/);
});
