import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDurableClaims, durableRunKey } from '../../server/workforce/smart-tasks/durable-claims.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const identity = { companyId: A, taskId: 'quote-follow-up', taskVersion: '1.0.0', kind: 'event', ref: 'event|reference#1' };

// Models the parameterised SQL contract, not PostgreSQL or RLS itself.
function database() {
  const rows = new Map();
  const calls = [];
  return { calls, async query(sql, args) {
    calls.push({ sql, args });
    const [company_id, run_key] = args;
    const k = company_id + ':' + run_key;
    const old = rows.get(k);
    if (sql.startsWith('INSERT')) {
      if (old) return { rows: [], rowCount: 0 };
      const row = { company_id, run_key, task_id: args[2], task_version: args[3], phase: 'ready', next_step: 0, revision: 1 };
      rows.set(k, row);
      return { rows: [structuredClone(row)], rowCount: 1 };
    }
    if (sql.startsWith('SELECT')) return { rows: old ? [structuredClone(old)] : [], rowCount: old ? 1 : 0 };
    const [, , revision, phases, phase, increment, needsStep] = args;
    if (!old || old.revision !== revision || !phases.includes(old.phase) || (needsStep && old.next_step >= 20)) return { rows: [], rowCount: 0 };
    const row = { ...old, phase, next_step: old.next_step + increment, revision: revision + 1 };
    rows.set(k, row);
    return { rows: [structuredClone(row)], rowCount: 1 };
  }};
}

test('stable hashed firing key isolates tenant, task, version, kind and occurrence', () => {
  const first = durableRunKey(identity);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(durableRunKey({ ...identity }), first);
  for (const patch of [{ companyId: B }, { taskId: 'booking-reminder' }, { taskVersion: '1.0.1' }, { kind: 'manual' }, { ref: 'event|reference#2' }]) {
    assert.notEqual(durableRunKey({ ...identity, ...patch }), first);
  }
  for (const patch of [{ companyId: 'tenant' }, { ref: '' }, { ref: ' '.repeat(4) }, { ref: 'x'.repeat(201) }, { taskVersion: 'x' }, { kind: 'other' }]) {
    assert.throws(() => durableRunKey({ ...identity, ...patch }), TypeError);
  }
});

test('atomic insert contract survives adapter recreation; no fallback on duplicate or other company', async () => {
  const db = database();
  const store = createDurableClaims(db);
  const [a, b] = await Promise.all([store.claim(identity), store.claim(identity)]);
  assert.equal([a,b].filter(Boolean).length, 1);
  const row = a ?? b;
  const restarted = createDurableClaims(db);
  assert.deepEqual(await restarted.get(A, row.key), row);
  assert.equal(await restarted.claim(identity), null);
  assert.equal(await restarted.get(B, row.key), null);
  assert.equal(await restarted.advance(B, row.key, row.revision, 'begin_step'), null);
  assert.match(db.calls[0].sql, /ON CONFLICT \(company_id,run_key\) DO NOTHING/);
  assert.ok(!db.calls[0].args.includes(identity.ref));
  assert.ok(db.calls.slice(2).every(call => /WHERE company_id=\$1 AND run_key=\$2/.test(call.sql) || call.sql.startsWith('INSERT')));
});

test('compare-and-set prevents duplicate cursor progression and requires explicit approval transition', async () => {
  const store = createDurableClaims(database());
  let row = await store.claim(identity);
  row = await store.advance(A, row.key, row.revision, 'await_approval');
  assert.equal(row.phase, 'awaiting_approval');
  assert.equal(await store.advance(A, row.key, row.revision, 'begin_step'), null);
  row = await store.advance(A, row.key, row.revision, 'approval_granted');
  const [a,b] = await Promise.all([store.advance(A,row.key,row.revision,'begin_step'),store.advance(A,row.key,row.revision,'begin_step')]);
  assert.equal([a,b].filter(Boolean).length, 1);
  row = a ?? b;
  assert.equal(row.phase, 'executing');
  assert.equal(await store.advance(A,row.key,row.revision - 1,'step_done'), null);
  row = await store.advance(A,row.key,row.revision,'step_done');
  assert.equal(row.nextStep, 1);
  assert.equal(await store.advance(A,row.key,row.revision,'step_done'), null);
  row = await store.advance(A,row.key,row.revision,'complete');
  assert.equal(row.phase, 'completed');
  assert.equal(await store.advance(A,row.key,row.revision,'begin_step'), null);
});

test('interrupted writes are not automatically replayed and DB errors propagate', async () => {
  const db = database();
  const store = createDurableClaims(db);
  let row = await store.claim(identity);
  row = await store.advance(A,row.key,row.revision,'begin_step');
  const recovered = createDurableClaims(db);
  assert.equal((await recovered.get(A,row.key)).phase, 'executing');
  assert.equal(await recovered.advance(A,row.key,row.revision,'begin_step'), null);
  row = await recovered.advance(A,row.key,row.revision,'mark_uncertain');
  assert.equal(row.phase, 'uncertain');
  assert.equal(await recovered.advance(A,row.key,row.revision,'step_done'), null);
  const failed = createDurableClaims({ async query() { throw new Error('db down'); } });
  await assert.rejects(failed.claim(identity), /db down/);
  await assert.rejects(store.advance(A,row.key,0,'begin_step'), TypeError);
  await assert.rejects(store.advance(A,row.key,row.revision,'constructor'), TypeError);
});

test('rejects corrupt and cross-tenant rows rather than relabelling them', async () => {
  const store = createDurableClaims({ async query() {
    return { rowCount: 1, rows: [{ company_id: B, run_key: durableRunKey(identity), task_id: identity.taskId, task_version: identity.taskVersion, phase: 'ready', next_step: 0, revision: 1 }] };
  } });
  await assert.rejects(store.get(A,durableRunKey(identity)), /invalid persisted/);
});

test('migration candidate scopes identity, restricts grants and refuses destructive rollback', () => {
  const up = readFileSync(new URL('../../migrations/candidates/smart_task_run_claims.sql', import.meta.url), 'utf8');
  const down = readFileSync(new URL('../../migrations/candidates/smart_task_run_claims.down.sql', import.meta.url), 'utf8');
  assert.match(up, /PRIMARY KEY\(company_id,run_key\)/);
  assert.match(up, /FORCE ROW LEVEL SECURITY/);
  assert.match(up, /WITH CHECK \(company_id=nullif\(current_setting\('app.company_id',true\),''\)::uuid\)/);
  assert.match(up, /GRANT UPDATE\(phase,next_step,revision,updated_at\)/);
  assert.doesNotMatch(up, /GRANT (?:ALL|DELETE|TRUNCATE)/);
  assert.match(down, /IF EXISTS \(SELECT 1 FROM public.smart_task_run_claims\)/);
  assert.match(down, /ERRCODE='55000'/);
});
