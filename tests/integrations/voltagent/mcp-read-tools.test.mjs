// #383 Task 1 (read-only tools), Task 4 (approval check backed by approval records) and Task 5 (tenant isolation
// and negative tests across the real tool handlers). Run:
// node --test --experimental-transform-types tests/integrations/voltagent/mcp-read-tools.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { createMcpRegistry } from '../../../server/integrations/voltagent/mcp/tools.ts';
import { createReadTools, createApprovalCheck, mcpApprovalAction, MCP_READ_TOOL_NAMES } from '../../../server/integrations/voltagent/mcp/read-tools.ts';
import { hashToolParams } from '../../../server/workforce/runtime/tool-registry.ts';

const A = 'co-a';
const B = 'co-b';
const NOW = new Date('2026-12-13T12:00:00Z');

function sources() {
  const calls = [];
  const approvals = {
    async listPending(companyId, limit) {
      calls.push(['approvals', companyId, limit]);
      return companyId === A
        ? [{ id: 'ap-1', action: 'mcp:jobs.cancel', urgency: 'normal', createdAt: NOW, expiresAt: '2026-12-13T12:15:00Z', params: { phone: '+61400000000' } }]
        : [];
    },
  };
  const connectors = {
    async list(companyId) {
      calls.push(['connectors', companyId]);
      return companyId === A
        ? [{ connectorId: 'jobber', displayName: 'Jobber', state: 'healthy', lastSuccessAt: null, errorCount: 0, deadLetterCount: 0, tokenExpiresAt: null, sealed: 'v1:secret' }]
        : [];
    },
  };
  const roster = {
    async listAgents(companyId) {
      calls.push(['roster', companyId]);
      return companyId === A
        ? [{ companyId: A, agentId: 'ag-1', roleId: 'receptionist', teamId: null, status: 'active', autonomy: 'suggest', channels: ['voice'], permissions: ['bookings.create'] }]
        : [];
    },
  };
  return { calls, approvals, connectors, roster };
}

test('the read set is the three named tools, all read-only, and nothing writes', () => {
  const s = sources();
  const tools = createReadTools(s);
  assert.deepEqual(tools.map((t) => t.name), [...MCP_READ_TOOL_NAMES]);
  assert.ok(tools.every((t) => t.kind === 'read'));
  assert.deepEqual(createReadTools({}), [], 'a missing source means that tool is not offered');
});

test('each read tool answers for the calling company only, with fixed fields', async () => {
  const s = sources();
  const reg = createMcpRegistry({ enabled: true, tools: createReadTools(s) });
  const pending = await reg.call({ companyId: A, tool: 'approvals.pending' });
  assert.deepEqual(pending, { ok: true, result: [{ id: 'ap-1', action: 'mcp:jobs.cancel', urgency: 'normal', createdAt: NOW.toISOString(), expiresAt: '2026-12-13T12:15:00.000Z' }] });
  assert.ok(!JSON.stringify(pending).includes('+614'), 'approval params never leave');

  const health = await reg.call({ companyId: A, tool: 'connectors.health' });
  assert.equal(health.result[0].state, 'healthy');
  assert.ok(!JSON.stringify(health).includes('secret'));

  const agents = await reg.call({ companyId: A, tool: 'workforce.agents' });
  assert.deepEqual(Object.keys(agents.result[0]).sort(), ['agentId', 'autonomy', 'channels', 'roleId', 'status', 'teamId']);

  for (const tool of MCP_READ_TOOL_NAMES) {
    const other = await reg.call({ companyId: B, tool });
    assert.deepEqual(other, { ok: true, result: [] }, `${tool} gives company B nothing of company A's`);
  }
  assert.ok(s.calls.every(([, c]) => c === A || c === B));
});

test('params cannot choose the company, and bad limits fail closed with the fixed message', async () => {
  const s = sources();
  const reg = createMcpRegistry({ enabled: true, tools: createReadTools(s) });
  const out = await reg.call({ companyId: B, tool: 'approvals.pending', params: { companyId: A, company_id: A } });
  assert.deepEqual(out, { ok: true, result: [] });
  assert.equal(s.calls.at(-1)[1], B);
  for (const limit of [0, -1, 1.5, '10', null]) {
    const bad = await reg.call({ companyId: A, tool: 'approvals.pending', params: { limit } });
    assert.equal(bad.code, 'tool_failed', `limit ${String(limit)}`);
  }
  await reg.call({ companyId: A, tool: 'approvals.pending', params: { limit: 5000 } });
  assert.equal(s.calls.at(-1)[2], 100, 'limit is capped');
});

test('with the flag off nothing is listed or callable', async () => {
  const reg = createMcpRegistry({ enabled: false, tools: createReadTools(sources()) });
  assert.deepEqual(reg.list(), []);
  assert.equal((await reg.call({ companyId: A, tool: 'connectors.health' })).ok, false);
});

function records(rows) {
  const executed = new Set();
  return {
    executed,
    async getApproval(companyId, id) {
      const r = rows.find((x) => x.id === id && x.companyId === companyId);
      return r ? { ...r, executedAt: executed.has(id) ? NOW : r.executedAt ?? null } : null;
    },
    async markExecuted(companyId, id) {
      const r = rows.find((x) => x.id === id && x.companyId === companyId);
      if (!r || r.status !== 'approved' || executed.has(id)) return null;
      executed.add(id);
      return { id };
    },
  };
}

test('approval check: only an approved, unexpired, unused approval for this company, tool and params passes, once', async () => {
  const params = { jobId: 'j-1' };
  const hash = hashToolParams(params);
  const later = new Date(NOW.getTime() + 600_000);
  const rec = records([
    { id: 'ok', companyId: A, action: mcpApprovalAction('jobs.cancel'), status: 'approved', paramsSha256: hash, expiresAt: later },
    { id: 'pending', companyId: A, action: mcpApprovalAction('jobs.cancel'), status: 'pending', paramsSha256: hash, expiresAt: later },
    { id: 'old', companyId: A, action: mcpApprovalAction('jobs.cancel'), status: 'approved', paramsSha256: hash, expiresAt: new Date(NOW.getTime() - 1) },
    { id: 'nohash', companyId: A, action: mcpApprovalAction('jobs.cancel'), status: 'approved', paramsSha256: null, expiresAt: later },
  ]);
  const check = createApprovalCheck(rec, { now: () => NOW });
  assert.equal(await check('ok', B, 'jobs.cancel', hash), false, 'another company');
  assert.equal(await check('ok', A, 'jobs.delete', hash), false, 'another tool');
  assert.equal(await check('ok', A, 'jobs.cancel', hashToolParams({ jobId: 'j-2' })), false, 'other params');
  assert.equal(await check('pending', A, 'jobs.cancel', hash), false, 'not yet approved');
  assert.equal(await check('old', A, 'jobs.cancel', hash), false, 'expired');
  assert.equal(await check('nohash', A, 'jobs.cancel', hash), false, 'not bound to params');
  assert.equal(await check('missing', A, 'jobs.cancel', hash), false, 'unknown id');
  assert.equal(await check('ok', A, 'jobs.cancel', hash), true);
  assert.equal(await check('ok', A, 'jobs.cancel', hash), false, 'one approval, one call');
});

test('approval check fails closed when the records throw', async () => {
  const check = createApprovalCheck({
    async getApproval() { throw new Error('db down'); },
    async markExecuted() { throw new Error('db down'); },
  });
  assert.equal(await check('x', A, 'jobs.cancel', 'h'), false);
});

test('a write tool through the registry runs only with a valid approval, and only once', async () => {
  const params = { jobId: 'j-1' };
  const rec = records([{ id: 'ok', companyId: A, action: mcpApprovalAction('jobs.cancel'), status: 'approved', paramsSha256: hashToolParams(params), expiresAt: new Date(Date.now() + 600_000) }]);
  let runs = 0;
  const reg = createMcpRegistry({
    enabled: true,
    tools: [{ name: 'jobs.cancel', kind: 'write', handler: () => { runs += 1; return 'done'; } }],
    checkApproval: createApprovalCheck(rec),
  });
  assert.equal((await reg.call({ companyId: A, tool: 'jobs.cancel', params })).code, 'approval_required');
  assert.equal((await reg.call({ companyId: A, tool: 'jobs.cancel', params, approvalId: 'ok' })).ok, true);
  assert.equal((await reg.call({ companyId: A, tool: 'jobs.cancel', params, approvalId: 'ok' })).code, 'approval_rejected');
  assert.equal(runs, 1);
});
