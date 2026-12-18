/**
 * Two safety stops for agent work (#489): the company-wide stop in controls.ts, and the tool registry's limit on
 * input size. In-memory only: no network, no database, no timers.
 * Run: node --test --experimental-transform-types tests/workforce/safety-stops.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createControlState,
  pauseAgent,
  stopRun,
  canStartWork,
  isRunStopped,
  isCompanyStopped,
  stopAllAgentWork,
  resumeAllAgentWork,
} from '../../server/workforce/runtime/controls.ts';
import { createToolRegistry, DEFAULT_MAX_INPUT_BYTES } from '../../server/workforce/runtime/tool-registry.ts';

const A = 'company-a';
const B = 'company-b';
const OWNER = { kind: 'human', userId: 'owner-1' };
const BOT = { kind: 'agent', agentId: 'agent-1' };
const FIXED = () => new Date('2026-12-18T00:00:00.000Z');
const LATER = () => new Date('2026-12-18T01:00:00.000Z');

test('the company-wide stop refuses every agent of that company and stops its runs, and no other company', () => {
  const r = stopAllAgentWork(createControlState(), A, OWNER, { now: FIXED });
  assert.equal(r.ok, true);
  assert.deepEqual(r.entry, { companyId: A, stopped: true, changed: { by: 'human:owner-1', at: '2026-12-18T00:00:00.000Z' } });
  assert.equal(isCompanyStopped(r.state, A), true);
  assert.equal(isCompanyStopped(r.state, B), false);
  for (const agent of ['agent-1', 'agent-2', 'never-seen']) {
    assert.deepEqual(canStartWork(r.state, A, agent), { allowed: false, reason: 'company_stopped' });
    assert.deepEqual(canStartWork(r.state, B, agent), { allowed: true });
  }
  assert.equal(isRunStopped(r.state, 'any-run', A), true);
  assert.equal(isRunStopped(r.state, 'any-run', B), false);
  // Without a company the stop cannot be placed, so it does not stop other companies' runs.
  assert.equal(isRunStopped(r.state, 'any-run'), false);
});

test('only a human sets or lifts the company-wide stop', () => {
  const byAgent = stopAllAgentWork(createControlState(), A, BOT);
  assert.deepEqual([byAgent.ok, byAgent.reason], [false, 'human_only']);
  assert.equal(isCompanyStopped(byAgent.state, A), false);
  assert.equal(stopAllAgentWork(createControlState(), '', OWNER).reason, 'company_id_required');
  assert.equal(stopAllAgentWork(createControlState(), A, { kind: 'human', userId: '' }).reason, 'actor_invalid');

  const stopped = stopAllAgentWork(createControlState(), A, OWNER).state;
  const liftByAgent = resumeAllAgentWork(stopped, A, BOT);
  assert.deepEqual([liftByAgent.ok, liftByAgent.reason], [false, 'human_only']);
  assert.equal(isCompanyStopped(liftByAgent.state, A), true);
});

test('stopping twice keeps the first stamp, and lifting needs a stop', () => {
  const first = stopAllAgentWork(createControlState(), A, OWNER, { now: FIXED });
  const again = stopAllAgentWork(first.state, A, { kind: 'human', userId: 'owner-2' }, { now: LATER });
  assert.equal(again.ok, true);
  assert.equal(again.state, first.state);
  assert.equal(again.entry.changed.by, 'human:owner-1');
  const lift = resumeAllAgentWork(createControlState(), A, OWNER);
  assert.deepEqual([lift.ok, lift.reason], [false, 'invalid_transition']);
});

test('lifting the stop restores exactly the earlier agent and run states', () => {
  let state = createControlState();
  state = pauseAgent(state, A, 'paused-agent', OWNER).state;
  state = stopRun(state, A, 'run-stopped', OWNER).state;
  state = stopAllAgentWork(state, A, OWNER).state;
  // Changes made while stopped keep the stop.
  state = pauseAgent(state, A, 'agent-3', OWNER).state;
  state = stopRun(state, B, 'run-b', OWNER).state;
  assert.equal(isCompanyStopped(state, A), true);
  assert.equal(canStartWork(state, A, 'agent-1').reason, 'company_stopped');

  const lifted = resumeAllAgentWork(state, A, OWNER);
  assert.equal(lifted.ok, true);
  assert.equal(lifted.entry, null);
  state = lifted.state;
  assert.equal(isCompanyStopped(state, A), false);
  assert.equal(state.companies, undefined);
  assert.deepEqual(canStartWork(state, A, 'agent-1'), { allowed: true });
  assert.equal(canStartWork(state, A, 'paused-agent').reason, 'agent_paused');
  assert.equal(canStartWork(state, A, 'agent-3').reason, 'agent_paused');
  assert.equal(isRunStopped(state, 'run-stopped', A), true);
  assert.equal(isRunStopped(state, 'run-other', A), false);
  assert.equal(isRunStopped(state, 'run-b', B), true);
});

function registryWith(options = {}) {
  const gateCalls = [];
  const audited = [];
  let ran = 0;
  const registry = createToolRegistry({
    gate: {
      async gateAction(req) { gateCalls.push(req); return { status: 'pending', approval: { id: 'ap-1' } }; },
      async readApproval() { return null; },
      async claimApproval() { return false; },
    },
    redact: (value) => value,
    audit: { record: async (event) => { audited.push(event); } },
    ...options,
  });
  registry.register({
    id: 'notes.add',
    risk: 'low',
    access: 'write',
    schema: { text: { type: 'string', required: true } },
    handler: async () => { ran += 1; return { ok: true }; },
  });
  return { registry, gateCalls, audited, ran: () => ran };
}

const agent = { kind: 'agent', agentId: 'agent-1', roleId: 'role-1', autonomy: 'auto' };
// {"text":"..."} is 11 bytes plus the text.
const textOfBytes = (bytes) => 'x'.repeat(bytes - 11);

test('a tool input over the size limit is refused before the gate, the handler and any approval', async () => {
  const f = registryWith();
  const big = await f.registry.invoke({ companyId: A, toolId: 'notes.add', params: { text: textOfBytes(DEFAULT_MAX_INPUT_BYTES + 1) }, actor: agent });
  assert.equal(big.outcome, 'refused');
  assert.equal(big.reason, 'input_too_large');
  assert.equal(f.ran(), 0);
  assert.equal(f.gateCalls.length, 0);
  const decision = f.audited.find((e) => e.data?.reason === 'input_too_large');
  assert.ok(decision, 'the refusal is audited');
  assert.ok(!JSON.stringify(decision).includes('xxxxxxxxxx'), 'the audit holds no raw input');

  const fits = await f.registry.invoke({ companyId: A, toolId: 'notes.add', params: { text: textOfBytes(DEFAULT_MAX_INPUT_BYTES) }, actor: agent });
  assert.equal(fits.outcome, 'executed');
  assert.equal(f.ran(), 1);
});

test('the input limit counts UTF-8 bytes, can be set lower, and refuses a bad setting', async () => {
  const f = registryWith({ maxInputBytes: 64 });
  // 20 three-byte characters: 20 characters but 60 bytes, plus 11 bytes of JSON.
  const wide = await f.registry.invoke({ companyId: A, toolId: 'notes.add', params: { text: '€'.repeat(20) }, actor: agent });
  assert.equal(wide.reason, 'input_too_large');
  const narrow = await f.registry.invoke({ companyId: A, toolId: 'notes.add', params: { text: 'x'.repeat(20) }, actor: agent });
  assert.equal(narrow.outcome, 'executed');
  for (const bad of [0, -1, 1.5, Number.NaN]) {
    assert.throws(() => registryWith({ maxInputBytes: bad }), /maxInputBytes/);
  }
});
