// Front Desk Free AI spending cap (#542) on real PostgreSQL: atomic reservation under concurrent load,
// idempotent settle and release, revoked connections, the kill switch and the tenant read of the ledger.
// Skipped unless TZFD_PG_DISPOSABLE=true and TZFD_PG_INTEGRATION_URL point at a throwaway database
// prepared by scripts/tzfd-free-ai-postgres-prepare.mjs (the CI job "Front Desk Free AI cap on PostgreSQL").
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const enabled = process.env.TZFD_PG_DISPOSABLE === 'true' && Boolean(process.env.TZFD_PG_INTEGRATION_URL);
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

async function fixture() {
  const {default: pg} = await import('pg');
  const {createPostgresFreeAiBudgetStore} = await import('../../server/infrastructure/front-desk/budget-store-pg.ts');
  const {createFreeAiMeter, readFreeAiConfig} = await import('../../server/infrastructure/front-desk/free-ai-budget.ts');
  const {withTenant} = await import('../../server/infrastructure/database/tenant-context.ts');
  const pool = new pg.Pool({connectionString: process.env.TZFD_PG_INTEGRATION_URL, max: 12});
  await pool.query('TRUNCATE tzfd_ai_budget_ledger, tzfd_ai_usage_receipts, tzfd_ai_controls, tzfd_site_connections');
  const store = createPostgresFreeAiBudgetStore({pool, inTenant: (c, fn) => withTenant(pool, c, fn)});
  const connect = async (site, company, status = 'active') => {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO tzfd_site_connections (id, company_id, site_id, secret_ciphertext, status) VALUES ($1, $2, $3, 'x', $4)`,
      [id, company, site, status],
    );
    return id;
  };
  // The legacy meter now defaults off so a missing env value cannot enable hosted
  // AI. These tests exercise the meter itself, so opt in explicitly here.
  const meter = (config = {}) => createFreeAiMeter({store, config: {...readFreeAiConfig({TZFD_FREE_AI_ENABLED: '1'}), ...config}});
  return {pool, store, connect, meter, close: () => pool.end()};
}

const req = (site, company, connectionId, extra = {}) => ({
  siteId: site, companyId: company, connectionId, feature: 'faq.answer', nonce: randomUUID().replaceAll('-', ''), attempt: 1,
  model: 'gpt-4o-mini', inputTokensBound: 1000, outputTokensBound: 300, ...extra,
});
const PER_CALL = 528;
const usage = async () => ({value: 'ok', usage: {inputTokens: 1000, outputTokens: 300}});

test('concurrent calls on a 12-connection pool never reserve past the site cap', {skip: !enabled}, async () => {
  const f = await fixture();
  try {
    const conn = await f.connect('site-1', A);
    const m = f.meter({siteCapMicro: PER_CALL * 7});
    let calls = 0;
    const results = await Promise.all(Array.from({length: 60}, () => m.run(req('site-1', A, conn), async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 5));
      return usage();
    })));
    assert.equal(results.filter((r) => r.ok).length, 7);
    assert.equal(calls, 7);
    const {rows} = await f.pool.query(`SELECT scope, reserved_micro::int AS r, spent_micro::int AS s, requests FROM tzfd_ai_budget_ledger WHERE scope = 'site'`);
    assert.deepEqual(rows, [{scope: 'site', r: 0, s: PER_CALL * 7, requests: 7}]);
    const sum = await f.pool.query(`SELECT sum(actual_micro)::int AS total, count(*)::int AS n FROM tzfd_ai_usage_receipts`);
    assert.deepEqual(sum.rows[0], {total: PER_CALL * 7, n: 7});
  } finally { await f.close(); }
});

test('company cap holds across several sites racing each other', {skip: !enabled}, async () => {
  const f = await fixture();
  try {
    const conns = await Promise.all(['s-a', 's-b', 's-c', 's-d'].map((s) => f.connect(s, A)));
    const m = f.meter({companyCapMicro: PER_CALL * 5});
    const results = await Promise.all(conns.flatMap((c, i) => Array.from({length: 5}, () => m.run(req(['s-a', 's-b', 's-c', 's-d'][i], A, c), usage))));
    assert.equal(results.filter((r) => r.ok).length, 5);
    const {rows} = await f.pool.query(`SELECT (reserved_micro + spent_micro)::int AS used FROM tzfd_ai_budget_ledger WHERE scope = 'company'`);
    assert.ok(rows[0].used <= PER_CALL * 5);
  } finally { await f.close(); }
});

test('settle and release only move a reserved receipt once; uncertain calls keep the reservation', {skip: !enabled}, async () => {
  const f = await fixture();
  try {
    const conn = await f.connect('site-2', A);
    const m = f.meter();
    const {ModelCallError} = await import('../../server/infrastructure/front-desk/free-ai-budget.ts');
    await m.run(req('site-2', A, conn), async () => { throw new ModelCallError('timeout', 'unknown', true); });
    await m.run(req('site-2', A, conn), async () => { throw new ModelCallError('429', 'no', true); });
    const recs = await f.pool.query(`SELECT id::text, status FROM tzfd_ai_usage_receipts ORDER BY created_at`);
    assert.deepEqual(recs.rows.map((r) => r.status).sort(), ['released', 'settled_uncertain']);
    for (const r of recs.rows) {
      assert.equal(await f.store.release(r.id, 'again'), false);
      assert.equal(await f.store.settle(r.id, {status: 'settled', actualMicro: 1, tokensIn: 0, tokensOut: 0, embeddingTokens: 0, usageReported: true, modelVersion: null, providerRequestId: null, outcome: 'again'}), false);
    }
    const {rows} = await f.pool.query(`SELECT reserved_micro::int AS r, spent_micro::int AS s FROM tzfd_ai_budget_ledger WHERE scope = 'site'`);
    assert.deepEqual(rows[0], {r: 0, s: PER_CALL});
  } finally { await f.close(); }
});

test('a revoked connection, a duplicate request and the database pause are refused before the model', {skip: !enabled}, async () => {
  const f = await fixture();
  try {
    const revoked = await f.connect('site-3', A, 'revoked');
    const m = f.meter();
    let calls = 0;
    const counted = async () => { calls += 1; return usage(); };
    assert.deepEqual(await m.run(req('site-3', A, revoked), counted), {ok: false, reason: 'connection_inactive'});
    const live = await f.connect('site-4', A);
    // The body cannot move a site into another company: the connection row says A.
    assert.deepEqual(await m.run(req('site-4', B, live), counted), {ok: false, reason: 'connection_inactive'});
    const once = req('site-4', A, live);
    assert.equal((await m.run(once, counted)).ok, true);
    assert.deepEqual(await m.run(once, counted), {ok: false, reason: 'duplicate'});
    await f.store.setPaused(true, 'ci');
    assert.equal(await f.store.isPaused(), true);
    assert.deepEqual(await m.run(req('site-4', A, live), counted), {ok: false, reason: 'paused'});
    await f.store.setPaused(false, 'ci');
    assert.equal((await m.run(req('site-4', A, live), counted)).ok, true);
    assert.equal(calls, 2);
  } finally { await f.close(); }
});

test('a company reads only its own ledger rows, and never the receipts or controls', {skip: !enabled}, async () => {
  const f = await fixture();
  try {
    const m = f.meter();
    await m.run(req('site-a', A, await f.connect('site-a', A)), usage);
    await m.run(req('site-b', B, await f.connect('site-b', B)), usage);
    const a = await f.store.ledger((await import('../../server/infrastructure/front-desk/free-ai-budget.ts')).monthPeriod(Date.now()), A);
    assert.deepEqual(a.map((r) => [r.scope, r.companyId]).sort(), [['company', A], ['site', A]]);
    const {withTenant} = await import('../../server/infrastructure/database/tenant-context.ts');
    const all = await withTenant(f.pool, A, (db) => db.query('SELECT company_id::text FROM tzfd_ai_budget_ledger'));
    assert.ok(all.rows.every((r) => r.company_id === A));
    await assert.rejects(withTenant(f.pool, A, (db) => db.query('SELECT 1 FROM tzfd_ai_usage_receipts')), /permission denied/);
    await assert.rejects(withTenant(f.pool, A, (db) => db.query('SELECT 1 FROM tzfd_ai_controls')), /permission denied/);
    await assert.rejects(withTenant(f.pool, A, (db) => db.query(`UPDATE tzfd_ai_budget_ledger SET spent_micro = 0`)), /permission denied/);
  } finally { await f.close(); }
});
