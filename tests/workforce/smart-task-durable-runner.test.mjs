import test from 'node:test';
import assert from 'node:assert/strict';
import { runDurableSmartTask } from '../../server/workforce/smart-tasks/durable-runner.ts';
import { durableRunKey } from '../../server/workforce/smart-tasks/durable-claims.ts';

const companyId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const taskId = 'quote-follow-up';
const trigger = { kind: 'manual', ref: 'request-1', facts: { companyId } };
const definition = {
  id: taskId, version: '1.0.0', name: 'Quote follow up', objective: 'Prepare a quote follow up.',
  team: 'sales', trigger: { type: 'manual' }, timeoutMs: 10000, maxAttempts: 3,
  escalation: { action: 'staff_tasks.create' },
  steps: [
    { id: 'skip', kind: 'stop_if', when: [{ field: 'booking.cancelled', op: 'eq', value: true }], outcome: 'cancelled' },
    { id: 'draft', kind: 'action', action: 'messages.draft' },
    { id: 'notice', kind: 'action', action: 'notify.managers' },
  ],
};
function fixture() {
  const head = { companyId, taskId, currentVersion: '1.0.0', ownerUserId: 'owner', state: 'active', revision: 1 };
  const rows = new Map(), actions = [], transitions = [];
  const deps = {
    definitions: { async current(co,id) { return co === companyId && id === taskId ? { head: {...head}, definition: structuredClone(definition) } : null; } },
    claims: {
      async claim(identity) {
        const key = durableRunKey(identity);
        if (rows.has(key)) return null;
        const row = {companyId: identity.companyId, key, taskId: identity.taskId, taskVersion: identity.taskVersion, phase: 'ready', nextStep: 0, revision: 1};
        rows.set(key,row); return {...row};
      },
      async get(co,key) { const row = rows.get(key); return row?.companyId === co ? {...row} : null; },
      async advance(co,key,rev,command) {
        const row = rows.get(key);
        if (!row || row.companyId !== co || row.revision !== rev) return null;
        const rules = {begin_step:['ready','executing'],step_done:['executing','ready'],complete:['ready','completed'],cancel:['ready','cancelled'],fail:[row.phase,'failed'],mark_uncertain:['executing','uncertain']};
        const rule = rules[command];
        if (!rule || row.phase !== rule[0]) return null;
        const next = {...row,phase:rule[1],revision:rev+1,nextStep:row.nextStep+(command === 'step_done' ? 1 : 0)};
        rows.set(key,next); transitions.push(command); return {...next};
      },
    },
    actions: { async perform(req) {
      assert.equal(rows.get(req.runKey).phase,'executing');
      actions.push(req); return {ok:true};
    } },
    now: () => 1000,
    async authorize() { return true; },
  };
  return {deps,head,rows,actions,transitions};
}
const execute = f => runDurableSmartTask(companyId,taskId,trigger,f.deps);

test('existing runner advances every step including skips, and concurrent duplicate fires only once', async () => {
  const f = fixture();
  const [a,b] = await Promise.all([execute(f),execute(f)]);
  assert.deepEqual([a.receipt.outcome,b.receipt.outcome].sort(),['completed','duplicate']);
  assert.deepEqual(f.transitions,['begin_step','step_done','begin_step','step_done','begin_step','step_done','complete']);
  assert.equal(f.actions.length,2);
  assert.equal(f.actions[0].idempotencyKey,f.actions[0].runKey+'#draft');
  assert.match(f.actions[0].runKey,/^[0-9a-f]{64}$/);
  const row = [...f.rows.values()][0];
  assert.equal(row.phase,'completed');
  assert.equal(row.nextStep,3);
  assert.equal((await execute(f)).receipt.outcome,'duplicate');
  assert.equal(f.actions.length,2);
});

test('lost response is never retried or escalated; checkpoint remains uncertain', async () => {
  const f = fixture();
  f.deps.actions.perform = async req => {f.actions.push(req);throw new Error('lost response');};
  await assert.rejects(execute(f),/lost response/);
  assert.equal(f.actions.length,1);
  assert.equal([...f.rows.values()][0].phase,'uncertain');
  assert.equal((await execute(f)).receipt.outcome,'duplicate');
  assert.equal(f.actions.length,1);
});

test('retryable result without authoritative effect evidence is uncertain', async () => {
  const f = fixture();
  f.deps.actions.perform = async req => {f.actions.push(req);return {ok:false,error:'timeout',retryable:true};};
  await assert.rejects(execute(f),/outcome_uncertain/);
  assert.equal(f.actions.length,1);
  assert.equal([...f.rows.values()][0].phase,'uncertain');
});

test('permission revocation or changed head blocks subsequent dispatch', async () => {
  for (const revoke of [true,false]) {
    const f = fixture();
    f.deps.actions.perform = async req => {
      f.actions.push(req);
      if (!revoke) {f.head.state='paused';f.head.revision++;}
      return {ok:true};
    };
    f.deps.authorize = async () => !revoke || f.actions.length === 0;
    await assert.rejects(execute(f),/authorization_denied|head_changed/);
    assert.equal(f.actions.length,1);
    assert.equal([...f.rows.values()][0].nextStep,2);
  }
});

test('database failure before a step prevents dispatch; no memory fallback', async () => {
  const f = fixture();
  f.deps.claims.advance = async () => {throw new Error('database unavailable');};
  await assert.rejects(execute(f),/database unavailable/);
  assert.equal(f.actions.length,0);
  assert.equal((await execute(f)).receipt.outcome,'duplicate');
});

test('unsupported approval and model paths are refused before claiming', async () => {
  for (const step of [{id:'send',kind:'action',action:'messages.send'},{id:'ai',kind:'ai'}]) {
    const f = fixture();
    f.deps.definitions.current = async () => ({head:{...f.head},definition:{...definition,steps:[step]}});
    await assert.rejects(execute(f),/capability_not_configured/);
    assert.equal(f.rows.size,0);
    assert.equal(f.actions.length,0);
  }
});

test('stop condition finalizes without action and wrong tenant never claims', async () => {
  const f = fixture();
  const result = await runDurableSmartTask(companyId,taskId,{...trigger,facts:{companyId,booking:{cancelled:true}}},f.deps);
  assert.equal(result.receipt.outcome,'cancelled');
  assert.equal([...f.rows.values()][0].phase,'cancelled');
  assert.equal(f.actions.length,0);
  const wrong = fixture();
  const refused = await runDurableSmartTask(companyId,taskId,{...trigger,facts:{companyId:'other'}},wrong.deps);
  assert.equal(refused.receipt.outcome,'refused');
  assert.equal(wrong.rows.size,0);
});


test('uncertain escalation after known action failure is never reported as a definite failure or replayed', async () => {
  for (const lostResponse of [false,true]) {
    const f = fixture();
    f.deps.actions.perform = async req => {
      f.actions.push(req);
      if (req.stepId !== 'escalation') return {ok:false,error:'known rejection',retryable:false};
      if (lostResponse) throw new Error('lost escalation response');
      return {ok:false,error:'escalation timeout',retryable:true};
    };
    await assert.rejects(execute(f),/durable_escalation_outcome_uncertain|lost escalation response/);
    assert.deepEqual(f.actions.map(a=>a.stepId),['draft','escalation']);
    assert.equal([...f.rows.values()][0].phase,'uncertain');
    assert.equal((await execute(f)).receipt.outcome,'duplicate');
    assert.equal(f.actions.length,2);
  }
});
