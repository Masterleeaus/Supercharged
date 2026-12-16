// Agent Team request routes (issue 489): team-approve, team-reject and the owner-only amount.
// Who may decide comes from the injected team store (live membership in PostgreSQL), not the global role.
// Fakes only: no database, no network beyond a local listener.

const SILENT = () => {};
console.log = SILENT;
console.info = SILENT;
console.warn = SILENT;

import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import express from 'express';

const AUDIT_STUB = `
export const audited = [];
export async function logAuditEvent(event) { globalThis.__teamRouteAudit.push(event); }
`;
const AUTH_STUB = `
export function requireRole() { return (req, res) => res.status(403).json({ error: 'role guard reached' }); }
`;
const HOOK = `
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
let stubs = [];
export function initialize(data) { stubs = data.stubs; }
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('.')) {
    const hit = stubs.find(([suffix]) => specifier.endsWith(suffix));
    if (hit) {
      return { url: 'data:text/javascript,' + encodeURIComponent(hit[1]), format: 'module', shortCircuit: true };
    }
    if (!/\\.[cm]?[jt]s$/.test(specifier)) {
      for (const candidate of [specifier + '.ts', specifier + '/index.ts']) {
        const url = new URL(candidate, context.parentURL);
        if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
      }
    }
  }
  return next(specifier, context);
}
`;
globalThis.__teamRouteAudit = [];
register('data:text/javascript,' + encodeURIComponent(HOOK), import.meta.url, {
  data: {
    stubs: [
      ['/services/audit-log', AUDIT_STUB],
      ['/middleware/auth', AUTH_STUB],
    ],
  },
});

const { createApprovalRouter, APPROVAL_ROUTES } = await import('../../server/modules/approvals/approval-routes.ts');

const TENANT = '11111111-1111-4111-8111-111111111111';
const ATTACKER = '22222222-2222-4222-8222-222222222222';
const AUDIT = globalThis.__teamRouteAudit;

function codeError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

describe('Agent Team request routes', () => {
  let server;
  let base;
  let calls;
  let script;
  let withoutTeam;
  let baseWithoutTeam;

  const service = {
    getApproval: async (companyId, id) => { calls.push({ name: 'getApproval', companyId, id }); return { id, status: script.viewStatus ?? 'approved' }; },
    notifyDecision: (companyId, id, status) => { calls.push({ name: 'notifyDecision', companyId, id, status }); },
    listApprovals: async () => [],
    listRules: async () => [],
  };

  const team = {
    decide: async (input) => { calls.push({ name: 'decide', input }); return script.decide; },
    readLimit: async (companyId, actor) => {
      calls.push({ name: 'readLimit', companyId, actor });
      if (script.readError) throw codeError(script.readError);
      return { ownerOnlyAboveCents: 100000, revision: null };
    },
    setLimit: async (companyId, actor, cents, revision) => {
      calls.push({ name: 'setLimit', companyId, actor, cents, revision });
      if (script.setError) throw codeError(script.setError);
      return { ownerOnlyAboveCents: cents, revision: (revision ?? 0) + 1 };
    },
  };

  function buildApp(deps) {
    const app = express();
    app.use(express.json());
    app.use('/api/approvals', (req, res, next) => {
      res.locals = res.locals ?? {};
      res.locals.companyId = TENANT;
      // The global role is irrelevant to team routes; give the weakest one.
      req.user = { id: 'u1', role: 'member', companyId: ATTACKER };
      req.userId = 'u1';
      next();
    });
    app.use('/api/approvals', createApprovalRouter(service, deps));
    return app;
  }

  before(async () => {
    calls = [];
    script = {};
    const app = buildApp({ teamApprovals: team });
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}/api/approvals`;
    const bare = buildApp({});
    await new Promise((resolve) => { withoutTeam = bare.listen(0, '127.0.0.1', resolve); });
    baseWithoutTeam = `http://127.0.0.1:${withoutTeam.address().port}/api/approvals`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => withoutTeam.close(resolve));
  });

  function reset(scripted = {}) {
    calls.length = 0;
    AUDIT.length = 0;
    for (const key of Object.keys(script)) delete script[key];
    Object.assign(script, scripted);
  }

  const send = (url, method, body) =>
    fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

  const DECIDED = { kind: 'decided', approvalId: 'ap-1', action: 'invoices.mark_sent', status: 'approved', amountCents: 25000, teamId: 'sales' };

  test('the routes are listed for the route inventory', () => {
    for (const path of ['/:id/team-approve', '/:id/team-reject']) assert.ok(APPROVAL_ROUTES.some((r) => r.method === 'POST' && r.path === path));
    assert.ok(APPROVAL_ROUTES.some((r) => r.method === 'GET' && r.path === '/team-limit'));
    assert.ok(APPROVAL_ROUTES.some((r) => r.method === 'PUT' && r.path === '/team-limit'));
  });

  test('team-approve decides through the team store for the verified company and actor, then notifies and audits', async () => {
    reset({ decide: DECIDED });
    const res = await send(`${base}/ap-1/team-approve`, 'POST', { reason: 'fine', companyId: ATTACKER });
    assert.equal(res.status, 200);
    const decide = calls.find((c) => c.name === 'decide');
    assert.deepEqual(decide.input, { companyId: TENANT, approvalId: 'ap-1', actorUserId: 'u1', decision: 'approved', reason: 'fine' });
    assert.deepEqual(calls.find((c) => c.name === 'notifyDecision'), { name: 'notifyDecision', companyId: TENANT, id: 'ap-1', status: 'approved' });
    assert.equal(AUDIT.length, 1);
    assert.equal(AUDIT[0].action, 'approval.approved');
    assert.equal(AUDIT[0].metadata.companyId, TENANT);
    assert.equal(AUDIT[0].metadata.decidedBy, 'dashboard:u1');
  });

  test('team-reject asks the store to reject', async () => {
    reset({ decide: { ...DECIDED, status: 'rejected' } });
    const res = await send(`${base}/ap-1/team-reject`, 'POST', {});
    assert.equal(res.status, 200);
    assert.equal(calls.find((c) => c.name === 'decide').input.decision, 'rejected');
    assert.equal(AUDIT[0].action, 'approval.rejected');
  });

  test('refusals map to clear statuses and nothing is notified or audited', async () => {
    const cases = [
      [{ kind: 'owner_required' }, 403, /owner/],
      [{ kind: 'forbidden' }, 403, /owner or an admin/],
      [{ kind: 'not_found' }, 404, /not found/],
      [{ kind: 'not_team' }, 409, /not an Agent Team request/],
      [{ kind: 'not_pending', status: 'approved' }, 409, /no longer pending/],
    ];
    for (const [outcome, status, text] of cases) {
      reset({ decide: outcome });
      const res = await send(`${base}/ap-1/team-approve`, 'POST', {});
      assert.equal(res.status, status, outcome.kind);
      const body = await res.json();
      assert.match(body.error, text);
      assert.equal(body.code, outcome.kind, 'a stable code lets the screen pick its message');
      assert.equal(calls.some((c) => c.name === 'notifyDecision'), false);
      assert.equal(AUDIT.length, 0);
    }
  });

  test('bad ids and reasons are refused before the store is called', async () => {
    reset({ decide: DECIDED });
    assert.equal((await send(`${base}/bad id!/team-approve`, 'POST', {})).status, 400);
    assert.equal((await send(`${base}/ap-1/team-approve`, 'POST', { reason: 'x'.repeat(501) })).status, 400);
    assert.equal(calls.some((c) => c.name === 'decide'), false);
  });

  test('without the team store the routes fail closed with 503', async () => {
    reset({ decide: DECIDED });
    assert.equal((await send(`${baseWithoutTeam}/ap-1/team-approve`, 'POST', {})).status, 503);
    assert.equal((await send(`${baseWithoutTeam}/team-limit`, 'GET')).status, 503);
    assert.equal((await send(`${baseWithoutTeam}/team-limit`, 'PUT', { ownerOnlyAboveCents: 1 })).status, 503);
  });

  test('GET team-limit reads for the verified company and is not taken for an approval id', async () => {
    reset();
    const res = await send(`${base}/team-limit`, 'GET');
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).limit, { ownerOnlyAboveCents: 100000, revision: null });
    assert.deepEqual(calls.find((c) => c.name === 'readLimit'), { name: 'readLimit', companyId: TENANT, actor: 'u1' });
    assert.equal(calls.some((c) => c.name === 'getApproval'), false);
  });

  test('GET team-limit for a member is refused with 403', async () => {
    reset({ readError: 'forbidden' });
    assert.equal((await send(`${base}/team-limit`, 'GET')).status, 403);
  });

  test('PUT team-limit passes only the amount and revision, and maps store errors', async () => {
    reset();
    const ok = await send(`${base}/team-limit`, 'PUT', { ownerOnlyAboveCents: 25000, expectedRevision: 2 });
    assert.equal(ok.status, 200);
    assert.deepEqual(calls.find((c) => c.name === 'setLimit'), { name: 'setLimit', companyId: TENANT, actor: 'u1', cents: 25000, revision: 2 });

    reset();
    assert.equal((await send(`${base}/team-limit`, 'PUT', { ownerOnlyAboveCents: 25000 })).status, 200);
    assert.equal(calls.find((c) => c.name === 'setLimit').revision, null);

    for (const [error, status] of [['forbidden', 403], ['conflict', 409], ['invalid', 400]]) {
      reset({ setError: error });
      const res = await send(`${base}/team-limit`, 'PUT', { ownerOnlyAboveCents: 1 });
      assert.equal(res.status, status, error);
      assert.equal((await res.json()).code, error);
    }
  });

  test('PUT team-limit refuses bad amounts, bad revisions and extra fields before the store', async () => {
    for (const body of [
      { ownerOnlyAboveCents: -1 },
      { ownerOnlyAboveCents: 1.5 },
      { ownerOnlyAboveCents: '100' },
      { ownerOnlyAboveCents: 100_000_000_001 },
      { ownerOnlyAboveCents: 1, expectedRevision: 0 },
      { ownerOnlyAboveCents: 1, companyId: ATTACKER },
      [],
    ]) {
      reset();
      assert.equal((await send(`${base}/team-limit`, 'PUT', body)).status, 400, JSON.stringify(body));
      assert.equal(calls.some((c) => c.name === 'setLimit'), false);
    }
  });
});
