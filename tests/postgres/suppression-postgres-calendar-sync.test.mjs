// Booking calendar event links on real PostgreSQL (issue #354, migration 0038). CI job suppression-postgres.
// Run: SUPPRESSION_PG_DISPOSABLE=true SUPPRESSION_PG_INTEGRATION_URL=... node --test --experimental-transform-types tests/postgres/suppression-postgres-calendar-sync.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createPostgresCalendarEventLinks } from '../../server/connectors/calendar/booking-sync-pg.ts';
import { enabled, fixture } from './suppression-postgres-support.mjs';

test('a calendar event link survives a new store, updates in place, and stays inside its company', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const a = randomUUID();
    const b = randomUUID();
    const links = createPostgresCalendarEventLinks({ pool: f.pool });
    const link = {
      companyId: a, appointmentId: 'appt-1', connectorId: 'google-calendar', eventId: 'ev123',
      status: 'held', startsAt: '2026-12-20T01:00:00.000Z', endsAt: '2026-12-20T02:00:00.000Z',
    };
    await links.put(link);
    await links.put({ ...link, status: 'confirmed' });

    const again = createPostgresCalendarEventLinks({ pool: f.pool });
    assert.deepEqual(await again.get(a, 'appt-1', 'google-calendar'), { ...link, status: 'confirmed' });
    assert.equal(await again.get(b, 'appt-1', 'google-calendar'), null, 'company B cannot read it');
    assert.equal(await again.get(a, 'appt-1', 'outlook-calendar'), null);

    const leaked = await withTenant(f.pool, b, (client) => client.query('SELECT count(*)::int AS n FROM booking_calendar_events WHERE company_id = $1', [a]));
    assert.equal(leaked.rows[0].n, 0, 'row-level security hides company A from company B');
    await assert.rejects(links.put({ ...link, status: 'unknown' }), 'the status check refuses other values');
  } finally {
    await f.close();
  }
});
