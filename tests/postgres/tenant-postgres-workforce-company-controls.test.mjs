/**
 * PostgreSQL proof for migration 0074 and server/workforce/runtime/company-controls-pg.ts (#489):
 * saved controls survive a store restart, compare-and-set holds under a race, row security isolates companies,
 * desk_app has no wider grant than it needs, and usage reads the real model budget ledger and run tables.
 * Runs in the tenant Postgres CI job (TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createPgCompanyControlsStore, createPgUsageSource } from '../../server/workforce/runtime/company-controls-pg.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const RUN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RUN_A_OLD = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RUN_B = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

test('company controls persist per company under row security with compare-and-set', { skip: !enabled }, async () => {
  const scratch = await createScratchDatabase();
  const pool = new pg.Pool({ connectionString: scratch.url, max: 4 });
  try {
    await ensureRestrictedRole(pool);
    await pool.query('GRANT USAGE ON SCHEMA public TO desk_app');
    await pool.query('CREATE TABLE public.companies(id uuid PRIMARY KEY, name text NOT NULL)');
    await pool.query("INSERT INTO public.companies VALUES($1,'A'),($2,'B')", [A, B]);
    await pool.query(readMigration('0074_workforce_company_controls'));
    await pool.query(readMigration('0074_workforce_company_controls'));
    const inTenant = (company, fn) => withTenant(pool, company, fn, { appRole: 'desk_app' });

    let store = createPgCompanyControlsStore(inTenant);
    assert.equal(await store.read(A), null);
    assert.deepEqual(await store.write(A, { roles: { estimator: { enabled: true, tier: 'suggest' } } }, 0), { ok: true, version: 1 });
    assert.deepEqual(await store.write(A, { roles: {} }, 0), { ok: false, reason: 'version_conflict' });
    assert.deepEqual(await store.write(A, { roles: {} }, 5), { ok: false, reason: 'version_conflict' });

    // Another company sees nothing and cannot overwrite company A's row.
    assert.equal(await store.read(B), null);
    assert.deepEqual(await store.write(B, { roles: {} }, 1), { ok: false, reason: 'version_conflict' });
    await assert.rejects(inTenant(B, (db) => db.query("INSERT INTO public.workforce_company_controls(company_id,version,controls) VALUES($1,1,'{}')", [A])));
    assert.deepEqual((await inTenant(B, (db) => db.query('SELECT company_id FROM public.workforce_company_controls'))).rows, []);

    // Survives a new store, and a race on the same version lets exactly one writer through.
    store = createPgCompanyControlsStore(inTenant);
    assert.deepEqual(await store.read(A), { version: 1, controls: { roles: { estimator: { enabled: true, tier: 'suggest' } } } });
    const race = await Promise.all([store.write(A, { roles: { r: 1 } }, 1), store.write(A, { roles: { r: 2 } }, 1)]);
    assert.equal(race.filter((outcome) => outcome.ok).length, 1);
    assert.equal((await store.read(A)).version, 2);

    // desk_app cannot change the key or delete rows; a non-object document is refused.
    await assert.rejects(inTenant(A, (db) => db.query('UPDATE public.workforce_company_controls SET company_id=$1', [B])));
    await assert.rejects(inTenant(A, (db) => db.query('DELETE FROM public.workforce_company_controls')));
    await assert.rejects(inTenant(A, (db) => db.query("UPDATE public.workforce_company_controls SET controls='[]'::jsonb")));
    // Without a company setting the policy hides every row.
    const unscoped = await pool.connect();
    try {
      await unscoped.query('BEGIN');
      await unscoped.query('SET LOCAL ROLE desk_app');
      assert.deepEqual((await unscoped.query('SELECT * FROM public.workforce_company_controls')).rows, []);
      await unscoped.query('ROLLBACK');
    } finally {
      unscoped.release();
    }

    await pool.query(readMigration('0074_workforce_company_controls', 'down'));
    assert.equal((await pool.query("SELECT to_regclass('public.workforce_company_controls') AS t")).rows[0].t, null);
  } finally {
    await pool.end();
    await scratch.drop();
  }
});

test('usage reads the model budget ledger in the tenant transaction and runs by company', { skip: !enabled }, async () => {
  const scratch = await createScratchDatabase();
  const pool = new pg.Pool({ connectionString: scratch.url, max: 4 });
  try {
    await ensureRestrictedRole(pool);
    await pool.query('GRANT USAGE ON SCHEMA public TO desk_app');
    await pool.query('CREATE TABLE public.companies(id uuid PRIMARY KEY, name text NOT NULL)');
    await pool.query("INSERT INTO public.companies VALUES($1,'A'),($2,'B')", [A, B]);
    // Use the registered migration's exact workforce section, not a parallel test-only run schema.
    const parity = readMigration('0055_fresh_install_schema_parity');
    const start = parity.indexOf('CREATE TABLE IF NOT EXISTS public.workforce_runs (');
    const end = parity.indexOf('-- 3. Conversation store columns', start);
    assert.ok(start >= 0 && end > start);
    await pool.query(parity.slice(start, end));
    await pool.query(readMigration('0057_workforce_model_budget'));

    const run = "INSERT INTO workforce_runs(id,company_id,status,team,limits,budget_max_tokens,budget_max_tool_calls,retry,created_at) VALUES($1,$2,'completed','{}','{}',1000,10,'{}',$3)";
    await pool.query(run, [RUN_A, A, '2026-12-18T05:00:00Z']);
    await pool.query(run, [RUN_A_OLD, A, '2026-12-17T23:59:59Z']);
    await pool.query(run, [RUN_B, B, '2026-12-18T06:00:00Z']);
    const call = "INSERT INTO workforce_tool_calls(id,company_id,run_id,attempt,tool_name,params_sha256,outcome) VALUES(gen_random_uuid(),$1,$2,1,'jobs.read',repeat('0',64),'executed')";
    await pool.query(call, [A, RUN_A]);
    await pool.query(call, [A, RUN_A]);
    await pool.query(call, [B, RUN_B]);
    const ledger = `INSERT INTO public.workforce_model_budget(company_id,run_id,call_id,attempt,model,budget_day,max_input_tokens,max_output_tokens,
      input_price_micros,output_price_micros,accounted_tokens,accounted_micros) VALUES($1,$2,gen_random_uuid(),1,'m',$3,$4,$5,1000000,1000000,$6,$6)`;
    const inTenant = (company, fn) => withTenant(pool, company, fn, { appRole: 'desk_app' });
    // Ledger rows are written the way the runtime writes them: inside the tenant transaction.
    await inTenant(A, (db) => db.query(ledger, [A, RUN_A, '2026-12-18', 10000, 5, 10005]));
    await inTenant(A, (db) => db.query(ledger, [A, RUN_A_OLD, '2026-12-17', 12000, 1, 12001]));
    await inTenant(B, (db) => db.query(ledger, [B, RUN_B, '2026-12-18', 12256, 9, 12265]));

    const usage = createPgUsageSource({ inTenant, db: pool });
    assert.deepEqual(await usage.read(A, Date.parse('2026-12-18T12:00:00Z')), {
      day: '2026-12-18',
      runsStarted: 1,
      spendCentsToday: 2,
      totals: { runs: 2, toolCalls: 2, tokens: 22006, spendCents: 3 },
    });
    assert.deepEqual(await usage.read(B, Date.parse('2026-12-18T12:00:00Z')), {
      day: '2026-12-18',
      runsStarted: 1,
      spendCentsToday: 2,
      totals: { runs: 1, toolCalls: 1, tokens: 12265, spendCents: 2 },
    });
  } finally {
    await pool.end();
    await scratch.drop();
  }
});
