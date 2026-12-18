// #710: a model budget reservation that waits on the company lock across UTC midnight is
// classified, checked and persisted in the new UTC day, so it cannot reuse the old day's room.
//
// PostgreSQL's clock cannot be moved, so this scratch database shadows clock_timestamp() for the
// test pool only: the pool's search_path lists a test schema before pg_catalog. The fixed fake
// dates are far from the real date, so a pass also proves the ledger reads clock_timestamp()
// after the lock and not now()/transaction_timestamp(), which stay at the real transaction start.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createModelBudgetPort } from '../../server/workforce/runtime/model-budget.mjs';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DAY1 = '2031-03-09';
const DAY2 = '2031-03-10';
// One reservation of 30 input + 10 output tokens costs 50 micros; the daily cap fits one, not two.
const policy = {
  model: 'approved', inputMicrosPerMillion: 1000000, outputMicrosPerMillion: 2000000,
  maxRunTokens: 1000, maxRunMicros: 1000, maxCompanyDayTokens: 1000, maxCompanyDayMicros: 60,
};
const request = (companyId, runId, callId) => ({ companyId, runId, callId, attempt: 1, model: 'approved', maxInputTokens: 30, maxOutputTokens: 10 });
const call = n => `cccccccc-cccc-4ccc-8ccc-${String(n).padStart(12, '0')}`;

test('a reservation waiting on the company lock across UTC midnight uses the new day for its cap and its row', { skip: enabled ? false : 'requires disposable PostgreSQL' }, async () => {
  const scratch = await createScratchDatabase();
  const admin = new pg.Client({ connectionString: scratch.url });
  const clockUrl = new URL(scratch.url);
  clockUrl.searchParams.set('options', '-c search_path=budget_test_clock,pg_catalog,public');
  const pool = new pg.Pool({ connectionString: clockUrl.toString(), max: 4 });
  const holder = new pg.Client({ connectionString: clockUrl.toString() });
  try {
    await admin.connect();
    await ensureRestrictedRole(admin);
    await admin.query('CREATE TABLE public.companies(id uuid PRIMARY KEY)');
    await admin.query('GRANT USAGE ON SCHEMA public TO desk_app');
    await admin.query('INSERT INTO public.companies(id) VALUES($1),($2)', [A, B]);
    await admin.query(readMigration('0057_workforce_model_budget'));
    await admin.query(`
      CREATE SCHEMA budget_test_clock;
      CREATE TABLE budget_test_clock.fake_now(at timestamptz NOT NULL);
      CREATE FUNCTION budget_test_clock.clock_timestamp() RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog AS 'SELECT at FROM budget_test_clock.fake_now';
      GRANT USAGE ON SCHEMA budget_test_clock TO desk_app;
      GRANT EXECUTE ON FUNCTION budget_test_clock.clock_timestamp() TO desk_app;`);
    const setClock = async at => {
      await admin.query('DELETE FROM budget_test_clock.fake_now');
      await admin.query('INSERT INTO budget_test_clock.fake_now(at) VALUES($1::timestamptz)', [at]);
    };
    const daysOf = async co => (await admin.query("SELECT to_char(budget_day,'YYYY-MM-DD') AS day, sum(accounted_micros)::text AS micros FROM public.workforce_model_budget WHERE company_id=$1 GROUP BY budget_day ORDER BY budget_day", [co])).rows;
    // Seed spend the restricted role could not write directly: 50 micros already used in a given UTC day.
    const seed = (co, day, n) => admin.query("INSERT INTO public.workforce_model_budget(company_id,run_id,call_id,attempt,model,budget_day,max_input_tokens,max_output_tokens,input_price_micros,output_price_micros,accounted_tokens,accounted_micros) VALUES($1,'seed',$2,1,'approved',$3::date,30,10,1000000,2000000,40,50)", [co, call(n), day]);
    const port = co => createModelBudgetPort(co, fn => withTenant(pool, co, fn, { appRole: 'desk_app' }), policy);

    // The shadow clock is what the restricted pool sees; the real clock is untouched for admin.
    await setClock(`${DAY1}T23:59:59.900Z`);
    const seen = await withTenant(pool, A, db => db.query("SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD') AS d, to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD') AS real"), { appRole: 'desk_app' });
    assert.equal(seen.rows[0].d, DAY1);
    assert.notEqual(seen.rows[0].real, DAY1);

    // Holds company A's reservation lock, as a concurrent reservation would.
    await holder.connect();
    const holdLock = async co => {
      await holder.query('BEGIN');
      await holder.query('SET LOCAL ROLE desk_app');
      await holder.query("SELECT set_config('app.company_id',$1,true)", [co]);
      await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text,710))', [co]);
    };
    const waitForLockWaiter = async () => {
      for (let i = 0; i < 200; i += 1) {
        const r = await admin.query("SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND NOT granted");
        if (r.rows[0].n > 0) return;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      throw new Error('reservation never waited on the company lock');
    };
    const crossMidnightWhileWaiting = async co => {
      await setClock(`${DAY1}T23:59:59.900Z`);
      await holdLock(co);
      const pending = port(co).reserve(request(co, 'run-wait', call(co === A ? 101 : 201)));
      await waitForLockWaiter();
      // Midnight passes while the reservation is queued behind the lock.
      await setClock(`${DAY2}T00:00:00.050Z`);
      await holder.query('COMMIT');
      return pending;
    };

    // Case 1: the new day is already nearly spent. A waiter that started before midnight must be
    // checked against the new day, so it is refused even though the old day has plenty of room.
    await seed(A, DAY2, 1);
    assert.equal(await crossMidnightWhileWaiting(A), null);
    assert.deepEqual(await daysOf(A), [{ day: DAY2, micros: '50' }]);

    // Case 2: the old day is full and the new day is empty. Before midnight the same request is
    // refused; a waiter that gets the lock after midnight is admitted and its row is in the new day.
    await seed(B, DAY1, 2);
    await setClock(`${DAY1}T23:59:59.000Z`);
    assert.equal(await port(B).reserve(request(B, 'run-early', call(202))), null);
    const admitted = await crossMidnightWhileWaiting(B);
    assert.ok(admitted);
    assert.deepEqual(await daysOf(B), [{ day: DAY1, micros: '50' }, { day: DAY2, micros: '50' }]);

    // The new day's cap now holds for everyone after the waiter: one more call does not fit.
    assert.equal(await port(B).reserve(request(B, 'run-after', call(203))), null);
    await admitted.settle({ outcome: 'success', usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } });
    const settled = await admin.query("SELECT to_char(budget_day,'YYYY-MM-DD') AS day, accounted_micros::text AS micros, outcome FROM public.workforce_model_budget WHERE company_id=$1 AND run_id='run-wait'", [B]);
    assert.deepEqual(settled.rows, [{ day: DAY2, micros: '9', outcome: 'success' }]);
    // Company A's ledger is untouched by B's day.
    assert.deepEqual(await daysOf(A), [{ day: DAY2, micros: '50' }]);
  } finally {
    await holder.end().catch(() => {});
    await pool.end();
    await admin.end();
    await scratch.drop();
  }
});
