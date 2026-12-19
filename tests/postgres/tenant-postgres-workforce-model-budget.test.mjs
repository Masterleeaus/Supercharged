import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createModelBudgetPort } from '../../server/workforce/runtime/model-budget.mjs';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const migration = '0057_workforce_model_budget';
const allowances = '0076_workforce_model_budget_pool';
const policy = {
  model: 'approved', inputMicrosPerMillion: 1000000, outputMicrosPerMillion: 2000000,
  maxRunTokens: 100, maxRunMicros: 60, pool: 'assistant', period: 'day', maxPeriodTokens: 100, maxPeriodMicros: 60,
};
const request = { companyId: A, runId: 'run-1', callId: C, attempt: 1, model: 'approved', maxInputTokens: 30, maxOutputTokens: 10 };

test('registered model budget serializes tenant reservations and preserves receipts under rollback', { skip: enabled ? false : 'requires disposable PostgreSQL' }, async () => {
  const scratch = await createScratchDatabase();
  const admin = new pg.Client({ connectionString: scratch.url });
  const pool = new pg.Pool({ connectionString: scratch.url, max: 4 });
  try {
    await admin.connect();
    await ensureRestrictedRole(admin);
    await admin.query('CREATE TABLE public.companies(id uuid PRIMARY KEY)');
    await admin.query('GRANT USAGE ON SCHEMA public TO desk_app');
    await admin.query('INSERT INTO public.companies(id) VALUES($1),($2)', [A, B]);
    await admin.query(readMigration(migration));
    await admin.query(readMigration(migration, 'down'));
    await admin.query(readMigration(migration));
    await admin.query(readMigration(allowances));
    await admin.query(readMigration(allowances, 'down'));
    await admin.query(readMigration(allowances));

    const transaction = co => fn => withTenant(pool, co, fn, { appRole: 'desk_app' });
    const port = co => createModelBudgetPort(co, transaction(co), policy);
    // Non-UTC session timezone must not alter the reservation's UTC bucket.
    const observedDays = [];
    const first = createModelBudgetPort(A, fn => transaction(A)(async db => {
      await db.query("SET LOCAL TIME ZONE 'Pacific/Auckland'");
      return fn({ async query(sql, args) {
        const result = await db.query(sql, args);
        if (sql.includes("clock_timestamp()") && sql.includes("AS budget_day")) observedDays.push(result.rows[0].budget_day);
        return result;
      } });
    }), policy);
    const requests = [request, { ...request, callId: D }];
    const results = await Promise.all(requests.map(r => first.reserve(r)));
    assert.equal(results.filter(Boolean).length, 1);
    const index = results.findIndex(Boolean);
    const winner = results[index];
    const winningRequest = requests[index];
    const rejectedRequest = requests[1 - index];
    // The reservation is committed before the handle is returned.
    const count = await admin.query('SELECT accounted_micros::text AS micros FROM public.workforce_model_budget WHERE company_id=$1', [A]);
    assert.deepEqual(count.rows, [{ micros: '50' }]);
    assert.equal(observedDays.length, 2);
    const persistedDay = await admin.query("SELECT to_char(budget_day,'YYYY-MM-DD') AS day FROM public.workforce_model_budget WHERE company_id=$1", [A]);
    assert.ok(observedDays.includes(persistedDay.rows[0].day));
    assert.equal(await port(A).reserve(winningRequest), null);
    assert.equal(await port(A).reserve({ ...rejectedRequest, runId: 'other-run' }), null);
    await assert.rejects(createModelBudgetPort(A, transaction(B), policy).reserve(rejectedRequest), /tenant-pinned/);
    const foreign = await transaction(B)(db => db.query('SELECT call_id FROM public.workforce_model_budget WHERE company_id=$1', [A]));
    assert.equal(foreign.rows.length, 0);

    await winner.settle({ outcome: 'success', usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } });
    const settled = await admin.query('SELECT accounted_tokens::text AS tokens,accounted_micros::text AS micros,outcome FROM public.workforce_model_budget WHERE company_id=$1', [A]);
    assert.deepEqual(settled.rows, [{ tokens: '7', micros: '9', outcome: 'success' }]);
    await assert.rejects(winner.settle({ outcome: 'unavailable', usage: null }), /already settled/);
    const second = await port(A).reserve(rejectedRequest);
    assert.ok(second);
    await second.settle({ outcome: 'rate_limited', usage: null });
    assert.equal(await port(A).reserve({ ...rejectedRequest, attempt: 2 }), null);
    const independent = await port(B).reserve({ ...request, companyId: B });
    assert.ok(independent);
    await independent.settle({ outcome: 'unavailable', usage: null });
    const totals = await admin.query('SELECT company_id, sum(accounted_micros)::text AS micros FROM public.workforce_model_budget GROUP BY company_id ORDER BY company_id');
    assert.deepEqual(totals.rows, [{ company_id: A, micros: '59' }, { company_id: B, micros: '50' }]);

    // Full migration runner may repeat with populated ledger. Preserve every receipt.
    await admin.query(readMigration(migration));
    await admin.query(readMigration(allowances));
    assert.deepEqual((await admin.query('SELECT company_id, sum(accounted_micros)::text AS micros FROM public.workforce_model_budget GROUP BY company_id ORDER BY company_id')).rows, totals.rows);
    assert.deepEqual((await admin.query('SELECT DISTINCT pool FROM public.workforce_model_budget')).rows, [{ pool: 'assistant' }]);
    await assert.rejects(admin.query(readMigration(migration, 'down')), { code: '55000' });
    await admin.query('ROLLBACK');
    await admin.query('ALTER TABLE public.workforce_model_budget OWNER TO desk_app');
    await admin.query('SET ROLE desk_app');
    try {
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM public.workforce_model_budget')).rows[0].n, 0);
      await assert.rejects(admin.query(readMigration(migration, 'down')), { code: '42501' });
      await admin.query('ROLLBACK');
      await assert.rejects(admin.query(readMigration(allowances)), { code: '42501' });
      await admin.query('ROLLBACK');
      await assert.rejects(admin.query(readMigration(allowances, 'down')), { code: '42501' });
    } finally {
      await admin.query('ROLLBACK');
      await admin.query('RESET ROLE');
    }
    assert.equal((await admin.query('SELECT count(*)::int AS n FROM public.workforce_model_budget')).rows[0].n, 3);
  } finally {
    await pool.end();
    await admin.end();
    await scratch.drop();
  }
});
