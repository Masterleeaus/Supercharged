// Licence: original TitanZero test code. No Mastra or VoltAgent source is copied.
// #383 Task 2: the internal MCP route. JSON-RPC 2.0 over one POST path, read tools only, company from the session.
// Run: node --test --experimental-transform-types tests/integrations/voltagent/mcp-route.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { readFileSync } from 'node:fs';
import { customerAccess, CUSTOMER_MEMBERSHIP_SQL } from '../../../server/routes/core/customer-access.ts';
import { requireCompanyScope } from '../../../server/middleware/company-scope.ts';
import { mountInternalMcp } from '../../../server/integrations/voltagent/mcp/mount.ts';
import { MCP_ROUTE_PATH } from '../../../server/integrations/voltagent/mcp/route.ts';

const CO1 = '11111111-1111-4111-8111-111111111111';
const CO2 = '22222222-2222-4222-8222-222222222222';

function guards({ role = 'admin', company = CO1, signedIn = true } = {}) {
  return {
    authenticate: (req, res, next) => (signedIn ? next() : res.status(401).json({ error: 'unauthorized' })),
    requireAdmin: (req, res, next) => (role === 'admin' ? next() : res.status(403).json({ error: 'forbidden' })),
    requireCompanyScope: (req, res, next) => {
      res.locals.companyId = company;
      next();
    },
  };
}

const sources = {
  approvals: {
    async listPending(companyId, limit) {
      return [{ id: `a-${companyId}`, action: 'send_sms', urgency: 'normal', createdAt: new Date(0), expiresAt: new Date(1000), params: { phone: 'secret' } }].slice(0, limit);
    },
  },
  roster: {
    async listAgents(companyId) {
      if (companyId !== CO1) return [];
      return [{ agentId: 'ag1', roleId: 'receptionist', teamId: null, status: 'active', autonomy: 'supervised', channels: ['sms'] }];
    },
  },
  connectors: {
    async list() {
      throw new Error('database password is hunter2');
    },
  },
};

async function start(opts = {}, env = { VOLTAGENT_MCP_ENABLED: 'true' }) {
  const app = express();
  app.use(express.json());
  const mounted = mountInternalMcp(app, { sources, env }, guards(opts));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const url = `http://127.0.0.1:${server.address().port}${MCP_ROUTE_PATH}`;
  const rpc = async (body) => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const text = await r.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    return { status: r.status, body: parsed };
  };
  return { mounted, rpc, close: () => new Promise((r) => server.close(r)) };
}

test('the route is not mounted unless the flag is exactly "true"', async () => {
  for (const env of [{}, { VOLTAGENT_MCP_ENABLED: '1' }]) {
    const t = await start({}, env);
    try {
      assert.equal(t.mounted, false);
      assert.equal((await t.rpc({ jsonrpc: '2.0', id: 1, method: 'ping' })).status, 404);
    } finally {
      await t.close();
    }
  }
});

test('initialize, ping and tools/list answer, listing only read tools', async () => {
  const t = await start();
  try {
    const init = await t.rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.equal(init.body.result.serverInfo.name, 'supercharged-internal');
    assert.deepEqual((await t.rpc({ jsonrpc: '2.0', id: 'p', method: 'ping' })).body.result, {});
    const list = await t.rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const names = list.body.result.tools.map((x) => x.name).sort();
    assert.deepEqual(names, ['approvals.pending', 'connectors.health', 'workforce.agents']);
    assert.ok(list.body.result.tools.every((x) => x.annotations.readOnlyHint === true));
    const note = await t.rpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(note.status, 202);
  } finally {
    await t.close();
  }
});

test('tools/call uses the session company and never returns approval parameters', async () => {
  const t = await start({ company: CO2 });
  try {
    const r = await t.rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'approvals.pending', arguments: { limit: 5 } } });
    assert.equal(r.body.result.isError, false);
    const rows = r.body.result.structuredContent.result;
    assert.equal(rows[0].id, `a-${CO2}`);
    assert.equal('params' in rows[0], false);
    assert.equal(JSON.stringify(r.body).includes('secret'), false);
    const agents = await t.rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'workforce.agents' } });
    assert.deepEqual(agents.body.result.structuredContent.result, [], 'another company sees none of CO1 agents');
  } finally {
    await t.close();
  }
});

test('a failing tool returns the fixed message, not the handler text', async () => {
  const t = await start();
  try {
    const r = await t.rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'connectors.health' } });
    assert.equal(r.body.result.isError, true);
    assert.equal(JSON.stringify(r.body).includes('hunter2'), false);
  } finally {
    await t.close();
  }
});

test('bad requests, unknown tools and unknown methods are refused', async () => {
  const t = await start();
  try {
    assert.equal((await t.rpc([{ jsonrpc: '2.0', id: 1, method: 'ping' }])).status, 400);
    assert.equal((await t.rpc({ id: 1, method: 'ping' })).status, 400);
    assert.equal((await t.rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'email.send' } })).body.error.code, -32602);
    assert.equal((await t.rpc({ jsonrpc: '2.0', id: 1, method: 'resources/list' })).body.error.code, -32601);
    assert.equal((await t.rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'approvals.pending', arguments: [] } })).body.error.code, -32602);
  } finally {
    await t.close();
  }
});

test('the guards run before any tool: signed-out and non-admin callers are refused', async () => {
  const out = await start({ signedIn: false });
  const staff = await start({ role: 'staff' });
  try {
    assert.equal((await out.rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).status, 401);
    assert.equal((await staff.rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).status, 403);
  } finally {
    await out.close();
    await staff.close();
  }
});

test('production MCP mount uses live native membership rather than JWT platform admin', () => {
  const source = readFileSync(new URL('../../../server/routes/core/workforce-comms-routes.ts', import.meta.url), 'utf8');
  const mount = source.slice(source.indexOf('const mounted = mountInternalMcp'), source.indexOf('if (mounted) logger.info'));
  assert.match(mount, /requireAdmin: customerAccess\(pool, true\)/);
  assert.doesNotMatch(mount, /requireAdmin: requireRole/);
});

test('mounted MCP denies stale, non-admin and inactive membership and permits current company owner/admin', async () => {
  const app = express();
  app.use(express.json());
  let rows = [];
  let failure = false;
  const db = { async query(sql, values) {
    assert.equal(sql, CUSTOMER_MEMBERSHIP_SQL);
    assert.deepEqual(values, ['actor', CO1]);
    if (failure) throw new Error('lookup unavailable');
    return { rows };
  } };
  mountInternalMcp(app, { sources, env: { VOLTAGENT_MCP_ENABLED: 'true' } }, {
    authenticate: (req, _res, next) => {
      req.userId = 'actor';
      req.user = { id: 'actor', role: 'admin', companyId: CO1 };
      next();
    },
    requireAdmin: customerAccess(db, true),
    requireCompanyScope: requireCompanyScope(),
  });
  const server = await new Promise(resolve => { const s = app.listen(0, () => resolve(s)); });
  const rpc = () => fetch('http://127.0.0.1:' + server.address().port + MCP_ROUTE_PATH, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  try {
    assert.equal((await rpc()).status, 403, 'no current active membership');
    rows = [{ role: 'member' }];
    assert.equal((await rpc()).status, 403, 'platform admin is not a company admin');
    rows = [{ role: 'owner' }];
    assert.equal((await rpc()).status, 200);
    rows = [{ role: 'admin' }];
    assert.equal((await rpc()).status, 200);
    rows = [];
    assert.equal((await rpc()).status, 403, 'revocation takes effect on next call');
    failure = true;
    assert.equal((await rpc()).status, 500, 'lookup failure denies access');
  } finally { await new Promise(resolve => server.close(resolve)); }
});
