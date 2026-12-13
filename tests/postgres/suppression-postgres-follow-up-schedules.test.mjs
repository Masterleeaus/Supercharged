// Follow-up schedule store on real PostgreSQL (issue #361, migration 0035). CI job suppression-postgres.
// Run: SUPPRESSION_PG_DISPOSABLE=true SUPPRESSION_PG_INTEGRATION_URL=... node --test --experimental-transform-types tests/postgres/suppression-postgres-follow-up-schedules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createPostgresScheduleStore } from '../../server/modules/marketing/workflows/follow-up-schedule-pg.ts';
import { loadSchedules, saveScheduleOverride } from '../../server/modules/marketing/workflows/follow-up-schedule-store.ts';
import { DEFAULT_SCHEDULES } from '../../server/modules/marketing/workflows/follow-up-schedule.ts';
import { enabled, fixture } from './suppression-postgres-support.mjs';

const edited = { steps: [{ afterHours: 48, kind: 'reminder' }, { afterHours: 240, kind: 'payment_demand' }], escalateAfterAttempts: 2, expireAfterHours: null };

test('an edited schedule survives a new store, stays inside its company, and can be reset', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const a = randomUUID();
    const b = randomUUID();
    const first = createPostgresScheduleStore({ pool: f.pool });
    const saved = await saveScheduleOverride(first, a, 'invoice', edited, 'admin-1');
    assert.equal(saved.ok, true);

    const second = createPostgresScheduleStore({ pool: f.pool });
    assert.deepEqual((await loadSchedules(second, a)).invoice.steps, edited.steps);
    assert.deepEqual(await loadSchedules(second, b), DEFAULT_SCHEDULES, 'company B keeps the defaults');

    const leaked = await withTenant(f.pool, b, (client) =>
      client.query('SELECT count(*)::int AS n FROM follow_up_schedule_overrides WHERE company_id = $1', [a]),
    );
    assert.equal(leaked.rows[0].n, 0, 'row-level security hides company A from company B');

    await second.remove(a, 'invoice');
    assert.deepEqual((await loadSchedules(second, a)).invoice, DEFAULT_SCHEDULES.invoice);
  } finally {
    await f.close();
  }
});

test('a stored row that no longer passes validation is ignored and the default applies', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const a = randomUUID();
    await withTenant(f.pool, a, (client) =>
      client.query(
        `INSERT INTO follow_up_schedule_overrides (company_id, kind, schedule) VALUES ($1, 'lead', $2::jsonb)`,
        [a, JSON.stringify({ steps: [{ afterHours: 5, kind: 'payment_demand' }] })],
      ),
    );
    const store = createPostgresScheduleStore({ pool: f.pool });
    assert.equal(await store.get(a, 'lead'), null);
    assert.deepEqual((await loadSchedules(store, a)).lead, DEFAULT_SCHEDULES.lead);
  } finally {
    await f.close();
  }
});
