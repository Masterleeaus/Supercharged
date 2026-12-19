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
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DAY1 = '2031-03-09';
const DAY2 = '2031-03-10';
// One reservation of 30 input + 10 output tokens costs 50 micros; the daily cap fits one, not two.
const policy = {
  model: 'approved', inputMicrosPerMillion: 1000000, outputMicrosPerMillion: 2000000,
  maxRunTokens: 1000, maxRunMicros: 1000, pool: 'assistant', period: 'day', maxPeriodTokens: 1000, maxPeriodMicros: 60,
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
    await admin.query(readMigration('0076_workforce_model_budget_pool'));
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
    const seed = (co, day, n) => admin.query("INSERT INTO public.workforce_model_budget(company_id,run_id,call_id,attempt,model,budget_day,max_input_tokens,max_output_tokens,input_price_micros,output_price_micros,accounted_tokens,accounted_micros,pool) VALUES($1,'seed',$2,1,'approved',$3::date,30,10,1000000,2000000,40,50,'assistant')", [co, call(n), day]);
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

// #710 / #1089, owner decision 18 December 2026: paid AI is capped per business per month, $8 for
// the Assistant and $25 for Agent Teams, as separate allowances in the same ledger. The month is
// the UTC calendar month. Caps here are scaled down: one request costs 50 micros.
const monthPolicy = (pool, maxPeriodMicros) => ({ ...policy, pool, period: 'month', maxPeriodMicros });

test('monthly allowances are separate per business and pool, and a waiter across a UTC month boundary uses the new month', { skip: enabled ? false : 'requires disposable PostgreSQL' }, async () => {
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
    // Receipts written before the allowance column existed are kept and classified by run id.
    const legacy = (runId, n) => admin.query("INSERT INTO public.workforce_model_budget(company_id,run_id,call_id,attempt,model,budget_day,max_input_tokens,max_output_tokens,input_price_micros,output_price_micros,accounted_tokens,accounted_micros) VALUES($1,$2,$3,1,'approved','2030-06-01'::date,30,10,1000000,2000000,40,50)", [B, runId, call(n)]);
    await legacy('smart-task-setup:overdue', 1);
    await legacy('draft-run', 2);
    const allowance = '0076_workforce_model_budget_pool';
    const pools = async () => (await admin.query('SELECT run_id, pool FROM public.workforce_model_budget WHERE budget_day=$1::date ORDER BY run_id', ['2030-06-01'])).rows;
    const backfilled = [{ run_id: 'draft-run', pool: 'assistant' }, { run_id: 'smart-task-setup:overdue', pool: 'smart_task' }];
    await admin.query(readMigration(allowance));
    assert.deepEqual(await pools(), backfilled);
    await admin.query(readMigration(allowance));
    await admin.query(readMigration(allowance, 'down'));
    await admin.query(readMigration(allowance));
    assert.deepEqual(await pools(), backfilled);
    await assert.rejects(admin.query("INSERT INTO public.workforce_model_budget(company_id,run_id,call_id,attempt,model,budget_day,max_input_tokens,max_output_tokens,input_price_micros,output_price_micros,accounted_tokens,accounted_micros,pool) VALUES($1,'bad',$2,1,'approved','2030-06-01'::date,30,10,1,1,1,1,'other')", [B, call(3)]), { code: '23514' });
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
    // Assistant fits one request a month (60 micros), Agent Teams fits two (110 micros).
    const assistant = co => createModelBudgetPort(co, fn => withTenant(pool, co, fn, { appRole: 'desk_app' }), monthPolicy('assistant', 60));
    const team = co => createModelBudgetPort(co, fn => withTenant(pool, co, fn, { appRole: 'desk_app' }), monthPolicy('team', 110));
    let n = 100;
    const next = (co, runId = 'run') => request(co, runId, call(n += 1));
    const spend = async (co, ledgerPool) => (await admin.query("SELECT to_char(budget_day,'YYYY-MM-DD') AS day, sum(accounted_micros)::text AS micros FROM public.workforce_model_budget WHERE company_id=$1 AND pool=$2 GROUP BY budget_day ORDER BY budget_day", [co, ledgerPool])).rows;

    await setClock('2031-01-03T10:00:00Z');
    assert.ok(await assistant(A).reserve(next(A)));
    // A later day in the same month still counts against the same monthly allowance.
    await setClock('2031-01-20T10:00:00Z');
    assert.equal(await assistant(A).reserve(next(A)), null);
    // Agent Teams has its own allowance: Assistant spend does not use it up, and it runs out on its own.
    assert.ok(await team(A).reserve(next(A)));
    assert.ok(await team(A).reserve(next(A)));
    assert.equal(await team(A).reserve(next(A)), null);
    // Another business's allowances are untouched by A's spend.
    assert.ok(await assistant(B).reserve(next(B)));
    assert.ok(await team(B).reserve(next(B)));
    assert.deepEqual(await spend(A, 'assistant'), [{ day: '2031-01-03', micros: '50' }]);
    assert.deepEqual(await spend(A, 'team'), [{ day: '2031-01-20', micros: '100' }]);
    // B's backfilled June 2030 receipt is in an earlier month, so it did not count against January.
    assert.deepEqual(await spend(B, 'assistant'), [{ day: '2030-06-01', micros: '50' }, { day: '2031-01-20', micros: '50' }]);

    // A's January Assistant allowance is spent. A request queued behind A's lock at 23:59:59.9 on
    // 31 January that gets the lock after midnight is checked and recorded in February.
    await setClock('2031-01-31T23:59:59.900Z');
    assert.equal(await assistant(A).reserve(next(A)), null);
    await holder.connect();
    await holder.query('BEGIN');
    await holder.query('SET LOCAL ROLE desk_app');
    await holder.query("SELECT set_config('app.company_id',$1,true)", [A]);
    await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text,710))', [A]);
    const pending = assistant(A).reserve(next(A, 'run-wait'));
    let waited = false;
    for (let i = 0; i < 200 && !waited; i += 1) {
      const r = await admin.query("SELECT count(*)::int AS n FROM pg_locks l JOIN pg_database d ON d.oid=l.database WHERE d.datname=current_database() AND l.locktype='advisory' AND NOT l.granted");
      waited = r.rows[0].n > 0;
      if (!waited) await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.ok(waited, 'reservation never waited on the company lock');
    await setClock('2031-02-01T00:00:00.050Z');
    await holder.query('COMMIT');
    const admitted = await pending;
    assert.ok(admitted);
    assert.deepEqual(await spend(A, 'assistant'), [{ day: '2031-01-03', micros: '50' }, { day: '2031-02-01', micros: '50' }]);
    // February's allowance now holds: one more Assistant request does not fit, Agent Teams still does.
    assert.equal(await assistant(A).reserve(next(A)), null);
    assert.ok(await team(A).reserve(next(A)));
    await admitted.settle({ outcome: 'success', usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } });

    // Agent Teams receipts exist now, so removing the allowance column is refused.
    await assert.rejects(admin.query(readMigration(allowance, 'down')), { code: '55000' });
    await admin.query('ROLLBACK');
    assert.equal((await admin.query("SELECT count(*)::int AS n FROM public.workforce_model_budget WHERE pool='team'")).rows[0].n, 4);
  } finally {
    await holder.end().catch(() => {});
    await pool.end();
    await admin.end();
    await scratch.drop();
  }
});


// Commercial policy uses the same restricted ledger and advisory lock, but one total
// managed allowance rather than the legacy pool caps. Price fixtures are deliberately
// large so only a few reservations reach the actual AUD commercial ceilings.
test('commercial reservations atomically share owner budget across funding modes', { skip: enabled ? false : 'requires disposable PostgreSQL' }, async () => {
  const scratch = await createScratchDatabase();
  const admin = new pg.Client({ connectionString: scratch.url });
  const pool = new pg.Pool({ connectionString: scratch.url, max: 6 });
  try {
    await admin.connect();
    await ensureRestrictedRole(admin);
    await admin.query('CREATE TABLE public.companies(id uuid PRIMARY KEY)');
    await admin.query('GRANT USAGE ON SCHEMA public TO desk_app');
    await admin.query('INSERT INTO public.companies(id) VALUES($1),($2),($3)', [A, B, C]);
    await admin.query(readMigration('0057_workforce_model_budget'));
    await admin.query(readMigration('0076_workforce_model_budget_pool'));
    // Fixture-only policy table: real owner settings/policy authority will be mounted separately.
    await admin.query('CREATE TABLE public.budget_test_policy(company_id uuid PRIMARY KEY, cap bigint NOT NULL)');
    await admin.query('INSERT INTO public.budget_test_policy VALUES($1,60000000),($2,60000000),($3,60000000)',[A,B,C]);
    await admin.query('GRANT SELECT ON public.budget_test_policy TO desk_app');
    const port = (co, lane, funding='managed', tier='agent_team', maxRunMicros=50000000) => {
      const commercial={funding,tier,priceCurrency:'AUD',priceRevision:'fixture-v1',companyMonthlyAudMicros:60000000,
        ...(funding==='managed'?{managedMonthlyAudMicros:tier==='assistant'?20000000:50000000}:{})};
      return createModelBudgetPort(co,fn=>withTenant(pool,co,fn,{appRole:'desk_app'}),{
        model:'approved',inputMicrosPerMillion:500000000000,outputMicrosPerMillion:500000000000,maxRunTokens:1000,maxRunMicros,pool:lane,commercial,
        resolveCommercialUnderLock:async(db,companyId)=>{
          const result=await db.query('SELECT cap::text FROM public.budget_test_policy WHERE company_id=$1',[companyId]);
          return result.rows.length===1?{...commercial,companyMonthlyAudMicros:Number(result.rows[0].cap)}:null;
        }
      });
    };
    let n=300;
    const next = co => { n++; return request(co, 'commercial-'+n, call(n)); };
    // 20 AUD each. Exactly two of three concurrent requests fit Team's 50 AUD.
    const admitted = await Promise.all(['assistant','team','smart_task'].map(lane => port(A,lane).reserve(next(A))));
    assert.equal(admitted.filter(Boolean).length, 2);
    assert.equal(await port(A,'assistant').reserve(next(A)),null);
    // Only one BYOK reservation fits the remaining shared company budget.
    const byok = await Promise.all(['assistant','team','smart_task'].map(lane => port(A,lane,'byok').reserve(next(A))));
    assert.equal(byok.filter(Boolean).length,1);
    assert.equal(await port(A,'team','byok').reserve(next(A)),null);
    const totals = await admin.query("SELECT funding_mode,sum(accounted_micros)::text AS micros FROM public.workforce_model_budget WHERE company_id=$1 GROUP BY funding_mode ORDER BY funding_mode",[A]);
    assert.deepEqual(totals.rows,[{funding_mode:'byok',micros:'20000000'},{funding_mode:'managed',micros:'40000000'}]);
    assert.equal(await port(A,'team').reserve(next(A)),null);
    // Another tenant's Assistant has its own 20 AUD total, not a share of A's.
    assert.ok(await port(B,'assistant','managed','assistant').reserve(next(B)));
    assert.equal(await port(B,'smart_task','managed','assistant').reserve(next(B)),null);
    // A cap change commits while the next BYOK reservation is queued behind the shared lock.
    // Company B has 20 AUD already charged; a stale 60 AUD snapshot would admit another 20.
    const writer = new pg.Client({connectionString:scratch.url});
    await writer.connect();
    let pending;
    try {
      await writer.query('BEGIN');
      await writer.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text,710))',[B]);
      pending=port(B,'assistant','byok').reserve(next(B));
      let waited=false;
      for(let i=0;i<200&&!waited;i++){
        const result=await admin.query("SELECT count(*)::int AS n FROM pg_locks l JOIN pg_database d ON d.oid=l.database WHERE d.datname=current_database() AND l.locktype='advisory' AND NOT l.granted");
        waited=result.rows[0].n>0;
        if(!waited)await new Promise(resolve=>setTimeout(resolve,25));
      }
      assert.ok(waited,'reservation did not wait for owner policy writer');
      await writer.query('UPDATE public.budget_test_policy SET cap=20000000 WHERE company_id=$1',[B]);
      await writer.query('COMMIT');
      assert.equal(await pending,null);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM public.workforce_model_budget WHERE company_id=$1',[B])).rows[0].n,1);
    }finally{
      await writer.query('ROLLBACK').catch(()=>{});
      await writer.end();
      if(pending)await pending.catch(()=>{});
    }
    // Two concurrent lanes in one run share the run-cost cap across funding modes.
    // The monthly company cap and managed ceiling would allow both; only the run cap rejects the second.
    const sharedRun = 'same-run-mixed-funding';
    n++;
    const managedReservation = port(C,'team','managed','agent_team',30000000).reserve(request(C,sharedRun,call(n)));
    n++;
    const byokReservation = port(C,'team','byok','agent_team',30000000).reserve(request(C,sharedRun,call(n)));
    const runAdmission = await Promise.all([managedReservation,byokReservation]);
    assert.equal(runAdmission.filter(Boolean).length,1);
    const runTotals = await admin.query("SELECT count(*)::int AS entries,sum(accounted_micros)::text AS micros,count(*) FILTER (WHERE price_currency IS DISTINCT FROM 'AUD')::int AS unresolved FROM public.workforce_model_budget WHERE company_id=$1 AND run_id=$2",[C,sharedRun]);
    assert.deepEqual(runTotals.rows,[{entries:1,micros:'20000000',unresolved:0}]);
    await assert.rejects(admin.query(readMigration('0076_workforce_model_budget_pool','down')),{code:'55000'});
    await admin.query('ROLLBACK');
  } finally {
    await pool.end();
    await admin.end();
    await scratch.drop();
  }
});
