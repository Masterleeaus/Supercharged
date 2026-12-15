import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createDefinitionStore } from '../../server/workforce/smart-tasks/definition-store.ts';
import { createDurableClaims } from '../../server/workforce/smart-tasks/durable-claims.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const owner = 'owner-1';
const draft = {
  id: 'quote-follow-up', version: '1.0.0', name: 'Follow up quote', objective: 'Draft a follow up for a quote.',
  team: 'sales', trigger: { type: 'manual' }, steps: [{ id: 'draft', kind: 'action', action: 'messages.draft' }],
  timeoutMs: 10000, maxAttempts: 2, escalation: { action: 'staff_tasks.create' },
};
const identity = { companyId: A, taskId: draft.id, taskVersion: draft.version, kind: 'event', ref: 'synthetic-event-1' };
const definitions = '0058_smart_task_definitions';
const checkpoints = '0059_smart_task_run_claims';

test('registered Smart Task stores preserve versions and checkpoints in real tenant transactions', { skip: enabled ? false : 'requires disposable PostgreSQL' }, async () => {
  const scratch = await createScratchDatabase();
  const admin = new pg.Client({ connectionString: scratch.url });
  const pool = new pg.Pool({ connectionString: scratch.url, max: 4 });
  try {
    await admin.connect();
    await ensureRestrictedRole(admin);
    await admin.query('CREATE TABLE public.users(id varchar PRIMARY KEY)');
    await admin.query('CREATE TABLE public.companies(id uuid PRIMARY KEY)');
    await admin.query('GRANT USAGE ON SCHEMA public TO desk_app');
    await admin.query('INSERT INTO public.users(id) VALUES($1)', [owner]);
    await admin.query('INSERT INTO public.companies(id) VALUES($1),($2)', [A, B]);
    // Apply only in the scratch database. Verify empty rollback and reapplication.
    for (const name of [definitions, checkpoints]) await admin.query(readMigration(name));
    for (const name of [checkpoints, definitions]) await admin.query(readMigration(name, 'down'));
    for (const name of [definitions, checkpoints]) await admin.query(readMigration(name));

    const defs = (co, fn) => withTenant(pool, co, db => fn(createDefinitionStore(db)), { appRole: 'desk_app' });
    const runs = (co, fn) => withTenant(pool, co, db => fn(createDurableClaims(db)), { appRole: 'desk_app' });
    const created = await Promise.all([
      defs(A, store => store.create(A, owner, draft)),
      defs(A, store => store.create(A, owner, draft)),
    ]);
    assert.equal(created.filter(Boolean).length, 1);
    const initial = created.find(Boolean);
    assert.equal(initial.state, 'draft');
    assert.deepEqual((await defs(A, store => store.current(A, draft.id))).definition, draft);
    assert.equal(await defs(B, store => store.current(A, draft.id)), null);
    assert.equal(await defs(B, store => store.current(B, draft.id)), null);
    await assert.rejects(defs(B, store => store.create(A, owner, draft)), { code: '42501' });

    const active = await defs(A, store => store.move(A, draft.id, initial.revision, 'active'));
    const edit = { ...draft, version: '1.1.0', name: 'Updated follow up' };
    assert.equal(await defs(A, store => store.replace(A, owner, active, edit)), null);
    const paused = await defs(A, store => store.move(A, draft.id, active.revision, 'paused'));
    const edits = await Promise.all([
      defs(A, store => store.replace(A, owner, paused, edit)),
      defs(A, store => store.replace(A, owner, paused, { ...edit, version: '1.2.0' })),
    ]);
    assert.equal(edits.filter(Boolean).length, 1);
    const current = edits.find(Boolean);
    assert.equal((await defs(A, store => store.current(A, draft.id))).head.currentVersion, current.currentVersion);
    assert.deepEqual(await defs(A, store => store.historical(A, draft.id, '1.0.0')), draft);
    assert.equal(await defs(A, store => store.move(A, draft.id, paused.revision, 'active')), null);
    assert.equal(await defs(B, store => store.historical(A, draft.id, '1.0.0')), null);
    await assert.rejects(withTenant(pool, A, db => db.query("UPDATE public.smart_task_definitions SET definition='{}'::jsonb WHERE company_id=$1", [A])), { code: '42501' });

    const claimed = await Promise.all([runs(A, store => store.claim(identity)), runs(A, store => store.claim(identity))]);
    assert.equal(claimed.filter(Boolean).length, 1);
    const first = claimed.find(Boolean);
    assert.deepEqual(await runs(A, store => store.get(A, first.key)), first);
    assert.equal(await runs(B, store => store.get(A, first.key)), null);
    assert.equal(await runs(B, store => store.advance(A, first.key, first.revision, 'begin_step')), null);
    await assert.rejects(runs(B, store => store.claim({ ...identity, ref: 'foreign-attempt' })), { code: '42501' });
    const approvals = await runs(A, store => store.advance(A, first.key, first.revision, 'await_approval'));
    assert.equal(await runs(A, store => store.advance(A, first.key, approvals.revision, 'begin_step')), null);
    const ready = await runs(A, store => store.advance(A, first.key, approvals.revision, 'approval_granted'));
    const started = await Promise.all([
      runs(A, store => store.advance(A, first.key, ready.revision, 'begin_step')),
      runs(A, store => store.advance(A, first.key, ready.revision, 'begin_step')),
    ]);
    assert.equal(started.filter(Boolean).length, 1);
    const executing = started.find(Boolean);
    // A fresh transaction observes the interrupted phase and cannot start it again.
    assert.equal((await runs(A, store => store.get(A, first.key))).phase, 'executing');
    assert.equal(await runs(A, store => store.advance(A, first.key, executing.revision, 'begin_step')), null);
    const uncertain = await runs(A, store => store.advance(A, first.key, executing.revision, 'mark_uncertain'));
    assert.equal(uncertain.phase, 'uncertain');
    assert.equal(await runs(A, store => store.advance(A, first.key, uncertain.revision, 'step_done')), null);
    assert.equal(await runs(A, store => store.claim(identity)), null);

    // Verify reapplication with populated rows, and prohibit orphan checkpoints.
    for (const name of [definitions, checkpoints]) await admin.query(readMigration(name));
    assert.deepEqual(await runs(A, store => store.get(A, first.key)), uncertain);
    assert.equal((await defs(A, store => store.current(A, draft.id))).head.currentVersion, current.currentVersion);
    await assert.rejects(runs(A, store => store.claim({ ...identity, taskVersion: '9.9.9', ref: 'unknown-version' })), { code: '23503' });

    // Privileged rollback must reject nonempty tables. Roll back the aborted
    // migration transaction before issuing any further query.
    for (const name of [checkpoints, definitions]) {
      await assert.rejects(admin.query(readMigration(name, 'down')), { code: '55000' });
      await admin.query('ROLLBACK');
    }
    // A table owner subject to FORCE RLS has DROP privilege but cannot see
    // another tenant's row. Turning row_security off must reject the query,
    // not allow the empty-table guard to drop hidden checkpoints.
    await admin.query('ALTER TABLE public.smart_task_run_claims OWNER TO desk_app');
    await admin.query('SET ROLE desk_app');
    try {
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM public.smart_task_run_claims')).rows[0].n, 0);
      await assert.rejects(admin.query(readMigration(checkpoints, 'down')), { code: '42501' });
    } finally {
      await admin.query('ROLLBACK');
      await admin.query('RESET ROLE');
    }
    assert.equal((await admin.query('SELECT count(*)::int AS n FROM public.smart_task_run_claims')).rows[0].n, 1);
    assert.equal((await admin.query('SELECT count(*)::int AS n FROM public.smart_task_definitions')).rows[0].n, 2);
  } finally {
    await pool.end();
    await admin.end();
    await scratch.drop();
  }
});
