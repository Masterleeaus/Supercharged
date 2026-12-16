/**
 * Issue 489: the tool registry's team rule. A call from an Agent Team run that changes money asks for approval even
 * where the policy allows it; routine work and reads run alone; the rule never loosens a call the policy gates.
 * In-memory audit, fake approval gate, fake handlers. No network, no database.
 * Run: node --test --experimental-transform-types tests/workforce/team-approval-gate.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createToolRegistry } from '../../server/workforce/runtime/tool-registry.ts';

const CO = 'company-1';

function fakeGate() {
  const approvals = new Map();
  let seq = 0;
  return {
    approvals,
    requests: [],
    async gateAction(req) {
      this.requests.push(req);
      const id = `ap-${++seq}`;
      approvals.set(id, {
        id, companyId: req.companyId, action: req.action, status: 'pending', decidedBy: null,
        paramsSha256: req.context.paramsSha256, executed: false,
        teamId: typeof req.context.teamId === 'string' ? req.context.teamId : null, teamApproved: false,
      });
      return { status: 'pending', approval: { id } };
    },
    async readApproval(_companyId, id) {
      const a = approvals.get(id);
      return a ? { ...a } : null;
    },
    async claimApproval(companyId, id) {
      const a = approvals.get(id);
      if (!a || a.companyId !== companyId || a.status !== 'approved' || a.executed) return false;
      a.executed = true;
      return true;
    },
    // viaTeamRoute: decided through the team decision route, which records context.teamDecision. A team request is
    // decided there by default; pass false to model the plain approve path.
    decide(id, status, decidedBy = 'dashboard:owner', viaTeamRoute = true) {
      const a = approvals.get(id);
      a.status = status;
      a.decidedBy = decidedBy;
      a.teamApproved = status === 'approved' && a.teamId !== null && viaTeamRoute;
    },
    // A stored row that the tool registry did not ask for, as another path could leave it.
    seed(id, fields) {
      approvals.set(id, { id, companyId: CO, status: 'approved', decidedBy: 'dashboard:owner', executed: false, teamId: null, teamApproved: false, ...fields });
    },
  };
}

const TOOLS = [
  { id: 'staff_tasks.create', risk: 'low', access: 'write', schema: { title: { type: 'string', required: true } } },
  { id: 'staff_tasks.link_invoice', risk: 'low', access: 'write', schema: { invoiceId: { type: 'string', required: true } } },
  { id: 'invoices.list', risk: 'low', access: 'read', schema: {} },
  { id: 'invoices.mark_sent', risk: 'low', access: 'write', schema: { amountCents: { type: 'number', required: true } } },
  { id: 'payments.refund', risk: 'low', access: 'write', category: 'money', schema: {} },
];

function setup() {
  const gate = fakeGate();
  const audited = [];
  const registry = createToolRegistry({
    gate,
    redact: (value) => value,
    audit: { record: async (event) => { audited.push(event); } },
  });
  const calls = {};
  for (const def of TOOLS) {
    calls[def.id] = 0;
    registry.register({ ...def, handler: async () => { calls[def.id] += 1; return { ok: true }; } });
  }
  return { registry, gate, audited, calls };
}

const agent = { kind: 'agent', agentId: 'agent-1', roleId: 'role-1', autonomy: 'auto' };
const call = (toolId, params, teamId) => ({ companyId: CO, toolId, params, actor: agent, teamId });

test('routine team work runs alone', async () => {
  const { registry, gate, calls } = setup();
  const result = await registry.invoke(call('staff_tasks.create', { title: 'Call back' }, 'operations'));
  assert.equal(result.outcome, 'executed');
  assert.equal(gate.requests.length, 0);
  assert.equal(calls['staff_tasks.create'], 1);
});

test('a read runs alone, even for Finance Administration', async () => {
  const { registry, gate, calls } = setup();
  const result = await registry.invoke(call('invoices.list', {}, 'finance-admin'));
  assert.equal(result.outcome, 'executed');
  assert.equal(gate.requests.length, 0);
  assert.equal(calls['invoices.list'], 1);
});

test('a money tool from a team asks, and the request is marked as a team request', async () => {
  const { registry, gate, calls, audited } = setup();
  const result = await registry.invoke(call('invoices.mark_sent', { amountCents: 25_000 }, 'sales'));
  assert.equal(result.outcome, 'awaiting_approval');
  assert.equal(calls['invoices.mark_sent'], 0);
  assert.equal(gate.requests.length, 1);
  assert.equal(gate.requests[0].context.teamId, 'sales');
  assert.equal(gate.requests[0].context.teamReason, 'money_tool');
  assert.ok(audited.some((e) => e.data?.outcome === 'awaiting_approval' && /team money change/.test(e.data.reason)));
});

test('a routine tool that names an invoice asks', async () => {
  const { registry, gate, calls } = setup();
  const result = await registry.invoke(call('staff_tasks.link_invoice', { invoiceId: 'inv-1' }, 'operations'));
  assert.equal(result.outcome, 'awaiting_approval');
  assert.equal(gate.requests[0].context.teamReason, 'money_record');
  assert.equal(calls['staff_tasks.link_invoice'], 0);
});

test('every Finance Administration change asks', async () => {
  const { registry, gate, calls } = setup();
  const result = await registry.invoke(call('staff_tasks.create', { title: 'Reconcile' }, 'finance-admin'));
  assert.equal(result.outcome, 'awaiting_approval');
  assert.equal(gate.requests[0].context.teamReason, 'finance_team');
  assert.equal(calls['staff_tasks.create'], 0);
});

test('the team call runs once after a human approval of the exact params, and only once', async () => {
  const { registry, gate, calls } = setup();
  const first = await registry.invoke(call('invoices.mark_sent', { amountCents: 25_000 }, 'sales'));
  gate.decide(first.approvalId, 'approved');
  const second = await registry.invoke({ ...call('invoices.mark_sent', { amountCents: 25_000 }, 'sales'), approvalId: first.approvalId });
  assert.equal(second.outcome, 'executed');
  assert.equal(calls['invoices.mark_sent'], 1);
  const third = await registry.invoke({ ...call('invoices.mark_sent', { amountCents: 25_000 }, 'sales'), approvalId: first.approvalId });
  assert.equal(third.outcome, 'refused');
  assert.equal(calls['invoices.mark_sent'], 1);
});

test('an approval for another amount does not cover the call', async () => {
  const { registry, gate, calls } = setup();
  const first = await registry.invoke(call('invoices.mark_sent', { amountCents: 25_000 }, 'sales'));
  gate.decide(first.approvalId, 'approved');
  const other = await registry.invoke({ ...call('invoices.mark_sent', { amountCents: 900_000 }, 'sales'), approvalId: first.approvalId });
  assert.equal(other.outcome, 'refused');
  assert.equal(other.reason, 'approval_mismatch');
  assert.equal(calls['invoices.mark_sent'], 0);
});

test('a policy auto-approval does not count for a team request', async () => {
  const { registry, gate, calls } = setup();
  const first = await registry.invoke(call('invoices.mark_sent', { amountCents: 100 }, 'sales'));
  gate.decide(first.approvalId, 'approved', 'policy:rule-1');
  const second = await registry.invoke({ ...call('invoices.mark_sent', { amountCents: 100 }, 'sales'), approvalId: first.approvalId });
  assert.equal(second.outcome, 'refused');
  assert.equal(second.reason, 'approval_not_human');
  assert.equal(calls['invoices.mark_sent'], 0);
});

test('without a team the policy alone decides, as before', async () => {
  const { registry, gate, calls } = setup();
  const result = await registry.invoke(call('invoices.mark_sent', { amountCents: 25_000 }, undefined));
  assert.equal(result.outcome, 'executed');
  assert.equal(gate.requests.length, 0);
  assert.equal(calls['invoices.mark_sent'], 1);
});

test('the team rule never loosens a policy gate: a money-category tool still asks, marked for the team', async () => {
  const { registry, gate, calls } = setup();
  const result = await registry.invoke(call('payments.refund', {}, 'operations'));
  assert.equal(result.outcome, 'awaiting_approval');
  assert.equal(gate.requests[0].context.teamId, 'operations');
  assert.equal(calls['payments.refund'], 0);
});

test('a malformed team id is refused, so it can never drop the team gate', async () => {
  const { registry, gate, calls } = setup();
  for (const teamId of ['', 'x'.repeat(65), 42, { id: 'sales' }]) {
    const result = await registry.invoke(call('invoices.mark_sent', { amountCents: 100 }, teamId));
    assert.equal(result.outcome, 'refused');
    assert.equal(result.reason, 'input_invalid');
  }
  assert.equal(gate.requests.length, 0);
  assert.equal(calls['invoices.mark_sent'], 0);
  // No team at all is still the plain policy path.
  assert.equal((await registry.invoke(call('staff_tasks.create', { title: 'A' }, null))).outcome, 'executed');
});

test('a team call cannot use an approved non-team row, even for the exact params', async () => {
  const { registry, gate, calls } = setup();
  const asked = await registry.invoke(call('invoices.mark_sent', { amountCents: 100 }, 'sales'));
  const sha = gate.approvals.get(asked.approvalId).paramsSha256;
  gate.seed('plain-row', { action: 'invoices.mark_sent', paramsSha256: sha });
  const result = await registry.invoke({ ...call('invoices.mark_sent', { amountCents: 100 }, 'sales'), approvalId: 'plain-row' });
  assert.equal(result.outcome, 'refused');
  assert.equal(result.reason, 'approval_mismatch');
  assert.equal(calls['invoices.mark_sent'], 0);
});

test("a team call cannot use another team's approved request", async () => {
  const { registry, gate, calls } = setup();
  const finance = await registry.invoke(call('invoices.mark_sent', { amountCents: 100 }, 'finance-admin'));
  gate.decide(finance.approvalId, 'approved');
  const result = await registry.invoke({ ...call('invoices.mark_sent', { amountCents: 100 }, 'sales'), approvalId: finance.approvalId });
  assert.equal(result.outcome, 'refused');
  assert.equal(result.reason, 'approval_mismatch');
  assert.equal(calls['invoices.mark_sent'], 0);
});

test("a non-team call cannot use a team's approved request", async () => {
  const { registry, gate, calls } = setup();
  const asked = await registry.invoke(call('payments.refund', {}, 'operations'));
  gate.decide(asked.approvalId, 'approved');
  const result = await registry.invoke({ ...call('payments.refund', {}, undefined), approvalId: asked.approvalId });
  assert.equal(result.outcome, 'refused');
  assert.equal(result.reason, 'approval_mismatch');
  assert.equal(calls['payments.refund'], 0);
});

test('a team request approved outside the team decision route does not count', async () => {
  const { registry, gate, calls } = setup();
  const asked = await registry.invoke(call('invoices.mark_sent', { amountCents: 100 }, 'sales'));
  gate.decide(asked.approvalId, 'approved', 'dashboard:owner', false);
  const result = await registry.invoke({ ...call('invoices.mark_sent', { amountCents: 100 }, 'sales'), approvalId: asked.approvalId });
  assert.equal(result.outcome, 'refused');
  assert.equal(result.reason, 'approval_mismatch');
  assert.equal(calls['invoices.mark_sent'], 0);
  assert.equal(gate.approvals.get(asked.approvalId).executed, false);
});

// The run engine passes its team's id to the registry, so a team run gets the team rule.
import { createRunEngine, createTeam, createMemoryRunStore } from '../../server/workforce/runtime/index.ts';

const ROLES = new Map([['lead', { id: 'lead', handoffTo: [], autonomy: 'auto', tools: ['staff_tasks.create'] }]]);
const roleSource = { getRole: (id) => ROLES.get(id) ?? null };

async function teamRun(teamId) {
  const store = createMemoryRunStore();
  const { registry, gate, calls } = setup();
  const engine = createRunEngine({
    registry,
    store,
    audit: { record: (e) => store.appendAudit(e) },
    now: () => new Date('2026-12-16T03:00:00Z'),
    sleep: async () => {},
  });
  const team = createTeam({ id: teamId, name: teamId, members: [{ roleId: 'lead', coordinator: true }] }, roleSource);
  const created = await engine.createRun({ companyId: CO, team, budget: { maxTokens: 1000, maxToolCalls: 10 } });
  assert.equal(created.ok, true, created.reason);
  const started = await engine.startRun(CO, created.run.id);
  assert.equal(started.ok, true, started.reason);
  return { engine, store, gate, calls, runId: created.run.id };
}

const LEAD = { kind: 'agent', agentId: 'lead-1', roleId: 'lead' };

test('a Finance Administration run waits for approval before its change runs', async () => {
  const { engine, store, gate, calls, runId } = await teamRun('finance-admin');
  const result = await engine.callTool(CO, runId, { toolId: 'staff_tasks.create', params: { title: 'Reconcile' }, actor: LEAD });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.tool.outcome, 'awaiting_approval');
  assert.equal(gate.requests[0].context.teamId, 'finance-admin');
  assert.equal(calls['staff_tasks.create'], 0);
  assert.equal((await store.getRun(CO, runId)).status, 'awaiting_approval');
});

test('an Operations run does the same routine task alone', async () => {
  const { engine, gate, calls, runId } = await teamRun('operations');
  const result = await engine.callTool(CO, runId, { toolId: 'staff_tasks.create', params: { title: 'Call back' }, actor: LEAD });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.tool.outcome, 'executed');
  assert.equal(gate.requests.length, 0);
  assert.equal(calls['staff_tasks.create'], 1);
});
