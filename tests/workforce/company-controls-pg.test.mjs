/**
 * Tests for server/workforce/runtime/company-controls-pg.ts with fake executors. No database, no network.
 * The PostgreSQL proof (RLS, grants, compare-and-set under the real role) is
 * tests/postgres/tenant-postgres-workforce-company-controls.test.mjs.
 * Run: node --test --experimental-transform-types tests/workforce/company-controls-pg.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditLogSink,
  catalogueRoleSource,
  createPgCompanyControlsStore,
  createPgUsageSource,
  microsToCents,
  utcDay,
} from '../../server/workforce/runtime/company-controls-pg.ts';

const CO_A = '11111111-1111-4111-8111-111111111111';
const CO_B = '22222222-2222-4222-8222-222222222222';

/** A tiny fake of workforce_company_controls that records which company each tenant transaction was for. */
function fakeControlsDb() {
  const rows = new Map();
  const calls = [];
  const inTenant = async (companyId, fn) => {
    calls.push(companyId);
    return fn({
      async query(text, params) {
        const [company] = params;
        // Row security: a tenant transaction only ever sees its own company.
        if (company !== companyId) return { rows: [] };
        if (text.startsWith('SELECT version, controls')) {
          const row = rows.get(company);
          return { rows: row ? [{ version: row.version, controls: structuredClone(row.controls) }] : [] };
        }
        if (text.startsWith('INSERT')) {
          if (rows.has(company)) return { rows: [] };
          rows.set(company, { version: 1, controls: JSON.parse(params[1]) });
          return { rows: [{ version: 1 }] };
        }
        if (text.startsWith('UPDATE')) {
          const row = rows.get(company);
          if (!row || row.version !== params[2]) return { rows: [] };
          row.version += 1;
          row.controls = JSON.parse(params[1]);
          return { rows: [{ version: row.version }] };
        }
        throw new Error(`unexpected query: ${text}`);
      },
    });
  };
  return { rows, calls, inTenant };
}

test('controls store: nothing saved reads null, first save is version 1, then compare-and-set', async () => {
  const db = fakeControlsDb();
  const store = createPgCompanyControlsStore(db.inTenant);
  assert.equal(await store.read(CO_A), null);
  assert.deepEqual(await store.write(CO_A, { roles: {} }, 0), { ok: true, version: 1 });
  assert.deepEqual(await store.read(CO_A), { version: 1, controls: { roles: {} } });
  // A second first-save loses the race.
  assert.deepEqual(await store.write(CO_A, { roles: { x: 1 } }, 0), { ok: false, reason: 'version_conflict' });
  // A stale version is refused and changes nothing.
  assert.deepEqual(await store.write(CO_A, { roles: { x: 1 } }, 2), { ok: false, reason: 'version_conflict' });
  assert.deepEqual(await store.write(CO_A, { roles: { x: 2 } }, 1), { ok: true, version: 2 });
  assert.deepEqual(await store.read(CO_A), { version: 2, controls: { roles: { x: 2 } } });
});

test('controls store: every query runs in the caller company tenant transaction', async () => {
  const db = fakeControlsDb();
  const store = createPgCompanyControlsStore(db.inTenant);
  await store.write(CO_A, { roles: {} }, 0);
  assert.equal(await store.read(CO_B), null);
  assert.deepEqual(await store.write(CO_B, { roles: {} }, 1), { ok: false, reason: 'version_conflict' });
  assert.deepEqual(db.calls, [CO_A, CO_B, CO_B]);
  assert.equal(db.rows.get(CO_A).version, 1);
});

test('controls store: refuses a bad expected version without touching the database, ignores malformed rows', async () => {
  const db = fakeControlsDb();
  const store = createPgCompanyControlsStore(db.inTenant);
  for (const bad of [-1, 1.5, Number.NaN]) {
    assert.deepEqual(await store.write(CO_A, {}, bad), { ok: false, reason: 'version_conflict' });
  }
  assert.deepEqual(db.calls, []);
  const odd = createPgCompanyControlsStore(async (_c, fn) => fn({ async query() { return { rows: [{ version: 1, controls: [] }] }; } }));
  assert.equal(await odd.read(CO_A), null);
  const zero = createPgCompanyControlsStore(async (_c, fn) => fn({ async query() { return { rows: [{ version: 0, controls: {} }] }; } }));
  assert.equal(await zero.read(CO_A), null);
});

test('micros convert to whole cents, rounding a part cent up', () => {
  assert.equal(microsToCents('0'), 0);
  assert.equal(microsToCents('1'), 1);
  assert.equal(microsToCents('10000'), 1);
  assert.equal(microsToCents('10001'), 2);
  assert.equal(microsToCents('1000000'), 100);
  assert.equal(microsToCents('99999999999999999999999999'), Number.MAX_SAFE_INTEGER);
  for (const bad of [null, undefined, '-5', '1.5', 'x', 12]) assert.equal(microsToCents(bad), 0);
});

test('utcDay uses UTC calendar day bounds', () => {
  const now = Date.parse('2026-12-18T23:30:00+11:00');
  assert.deepEqual(utcDay(now), { day: '2026-12-18', start: '2026-12-18T00:00:00.000Z', end: '2026-12-19T00:00:00.000Z' });
});

test('usage source: ledger read in the tenant transaction, run counts filtered by company on the owner pool', async () => {
  const tenantCalls = [];
  const ownerCalls = [];
  const usage = createPgUsageSource({
    inTenant: async (companyId, fn) => {
      tenantCalls.push(companyId);
      return fn({
        async query(text, params) {
          assert.match(text, /FROM public\.workforce_model_budget WHERE company_id = \$1::uuid/);
          assert.deepEqual(params, [CO_A, '2026-12-18']);
          return { rows: [{ micros_today: '1234567', micros_total: '5000000', tokens_total: '4200' }] };
        },
      });
    },
    db: {
      async query(text, params) {
        ownerCalls.push(params);
        assert.equal(params[0], CO_A);
        assert.match(text, /WHERE company_id = \$1::uuid/);
        if (text.includes('workforce_runs')) {
          assert.deepEqual(params.slice(1), ['2026-12-18T00:00:00.000Z', '2026-12-19T00:00:00.000Z']);
          return { rows: [{ runs_today: '3', runs_total: '17' }] };
        }
        assert.match(text, /workforce_tool_calls/);
        return { rows: [{ tool_calls: '40' }] };
      },
    },
  });
  const snapshot = await usage.read(CO_A, Date.parse('2026-12-18T05:00:00Z'));
  assert.deepEqual(snapshot, {
    day: '2026-12-18',
    runsStarted: 3,
    spendCentsToday: 124,
    totals: { runs: 17, toolCalls: 40, tokens: 4200, spendCents: 500 },
  });
  assert.deepEqual(tenantCalls, [CO_A]);
  assert.equal(ownerCalls.length, 2);
});

test('usage source: empty tables read as zero', async () => {
  const usage = createPgUsageSource({
    inTenant: async (_c, fn) => fn({ async query() { return { rows: [{ micros_today: '0', micros_total: '0', tokens_total: '0' }] }; } }),
    db: { async query() { return { rows: [{}] }; } },
  });
  const snapshot = await usage.read(CO_A, Date.parse('2026-01-01T00:00:00Z'));
  assert.deepEqual(snapshot.totals, { runs: 0, toolCalls: 0, tokens: 0, spendCents: 0 });
  assert.equal(snapshot.runsStarted, 0);
  assert.equal(snapshot.spendCentsToday, 0);
});

test('role source reads the active catalogue on every call and fails closed without one', () => {
  let catalogue;
  const roles = catalogueRoleSource(() => catalogue);
  assert.throws(() => roles(), /not loaded/);
  catalogue = new Map([['estimator', { id: 'estimator', name: 'Estimator', autonomy: 'suggest', tools: ['x'] }]]);
  assert.deepEqual(roles(), [{ id: 'estimator', name: 'Estimator', autonomy: 'suggest' }]);
});

test('audit sink passes the entry through and surfaces failures', async () => {
  const seen = [];
  const entry = { action: 'admin.settings_update', userId: 'u1', resourceType: 'company_controls', resourceId: CO_A, metadata: { companyId: CO_A, fromVersion: 0, toVersion: 1, changes: ['x'] } };
  await auditLogSink((e) => { seen.push(e); }).record(entry);
  assert.deepEqual(seen, [entry]);
  await assert.rejects(Promise.resolve(auditLogSink(async () => { throw new Error('down'); }).record(entry)), /down/);
});
