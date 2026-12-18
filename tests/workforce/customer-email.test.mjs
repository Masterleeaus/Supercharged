/**
 * Email delivery for customer_messages.send (#489): the address comes from the company's clients row, the shared
 * pre-send gate runs first, failures are fixed codes with no address, and the registry still requires an approval
 * before anything is sent. In-memory fakes only.
 * Run: node --test --experimental-transform-types tests/workforce/customer-email.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerEmailSend, CustomerEmailError, CUSTOMER_EMAIL_DEFAULT_SUBJECT } from '../../server/workforce/tools/customer-email.ts';
import { createGroup01ToolDefinitions, GROUP01_CUSTOMER_EMAIL_TIMEOUT_MS, GROUP01_WRITE_TIMEOUT_MS } from '../../server/workforce/tools/handlers/group-01.ts';
import { createToolRegistry } from '../../server/workforce/runtime/tool-registry.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C1 = '33333333-3333-4333-8333-333333333333';
const C2 = '44444444-4444-4444-8444-444444444444';
const ADDRESS = 'pat@example.test';

function fakeDb(clients) {
  const queries = [];
  return {
    queries,
    async query(sql, params) {
      queries.push({ sql, params });
      if (!/FROM clients WHERE company_id = \$1 AND id = \$2/.test(sql)) throw new Error(`unexpected query ${sql}`);
      const row = clients.find((c) => c.company_id === params[0] && c.id === params[1]);
      return { rows: row ? [{ email: row.email }] : [] };
    },
  };
}

function fakeGate(block = null) {
  const checks = [];
  const blocks = [];
  return {
    checks,
    blocks,
    async check(input) { checks.push(input); return block ? { allowed: false, reason: block } : { allowed: true }; },
    async recordBlock(record, reason) { blocks.push({ record, reason }); },
  };
}

function fakeTransport(result = { success: true, messageId: 'msg-1' }) {
  const sent = [];
  const send = async (message) => { sent.push(message); if (result instanceof Error) throw result; return result; };
  return { sent, send };
}

const CLIENTS = [
  { company_id: A, id: C1, email: ` ${ADDRESS} ` },
  { company_id: A, id: C2, email: null },
  { company_id: B, id: C1, email: 'other@example.test' },
];

test('a send needs a transport and the shared pre-send gate', () => {
  assert.throws(() => createCustomerEmailSend({ gate: fakeGate() }), /send function/);
  assert.throws(() => createCustomerEmailSend({ send: async () => ({ success: true }) }), /pre-send gate/);
});

test('the address comes from this company\'s clients row, the gate runs first, and the result holds no address', async () => {
  const db = fakeDb(CLIENTS);
  const gate = fakeGate();
  const t = fakeTransport();
  const send = createCustomerEmailSend({ send: t.send, gate });
  const result = await send(A, { clientId: C1, body: 'Hello', subject: 'Following up on your quote' }, db, 'owner-1');
  assert.deepEqual(result, { status: 'sent', sent: true, channel: 'email', messageId: 'msg-1' });
  assert.deepEqual(db.queries[0].params, [A, C1]);
  assert.deepEqual(gate.checks, [{ companyId: A, channel: 'email', address: ADDRESS, surface: 'reminder', actorId: 'owner-1' }]);
  assert.equal(t.sent.length, 1);
  assert.deepEqual(t.sent[0], { to: ADDRESS, subject: 'Following up on your quote', text: 'Hello', headers: { 'X-Titan-Source': 'agent-team' } });
  assert.ok(!JSON.stringify(result).includes('example.test'));

  const plain = await send(A, { clientId: C1, body: 'Hello' }, db, 'owner-1');
  assert.equal(plain.messageId, 'msg-1');
  assert.equal(t.sent[1].subject, CUSTOMER_EMAIL_DEFAULT_SUBJECT);
});

async function failure(promise) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof CustomerEmailError);
    assert.ok(!error.message.includes('example.test'), 'no address in the error');
    return [error.code, error.detail];
  }
  assert.fail('expected a refusal');
}

test('refusals are fixed codes, and nothing reaches the transport', async () => {
  const t = fakeTransport();
  const send = createCustomerEmailSend({ send: t.send, gate: fakeGate() });
  assert.deepEqual(await failure(send(A, { clientId: C1, body: 'x' }, undefined, 'a')), ['database_unavailable', null]);
  assert.deepEqual(await failure(send(A, { clientId: '55555555-5555-4555-8555-555555555555', body: 'x' }, fakeDb(CLIENTS), 'a')), ['client_not_found', null]);
  assert.deepEqual(await failure(send(A, { clientId: C2, body: 'x' }, fakeDb(CLIENTS), 'a')), ['client_has_no_email', null]);
  const bad = fakeDb([{ company_id: A, id: C1, email: 'not an address' }]);
  assert.deepEqual(await failure(send(A, { clientId: C1, body: 'x' }, bad, 'a')), ['client_has_no_email', null]);
  assert.equal(t.sent.length, 0);
});

test('a gate block is recorded and refuses the send', async () => {
  const gate = fakeGate('opted_out');
  const t = fakeTransport();
  const send = createCustomerEmailSend({ send: t.send, gate });
  assert.deepEqual(await failure(send(A, { clientId: C1, body: 'x' }, fakeDb(CLIENTS), 'owner-1')), ['send_blocked', 'opted_out']);
  assert.equal(gate.blocks.length, 1);
  assert.equal(gate.blocks[0].reason, 'opted_out');
  assert.equal(t.sent.length, 0);
});

test('a transport failure or throw is send_failed and carries no provider text', async () => {
  for (const result of [{ success: false, error: `bounced for ${ADDRESS}` }, new Error(`boom ${ADDRESS}`), null]) {
    const send = createCustomerEmailSend({ send: fakeTransport(result).send, gate: fakeGate() });
    assert.deepEqual(await failure(send(A, { clientId: C1, body: 'x' }, fakeDb(CLIENTS), 'a')), ['send_failed', null]);
  }
});

function sendDefinition(options) {
  return createGroup01ToolDefinitions(options).find((d) => d.id === 'customer_messages.send');
}
const ctx = (companyId) => ({ companyId, signal: new AbortController().signal, humanActorId: 'owner-1' });

test('customer_messages.send emails through the wired sender, and stays not implemented otherwise', async () => {
  const t = fakeTransport();
  const wired = sendDefinition({ db: fakeDb(CLIENTS), customerEmail: createCustomerEmailSend({ send: t.send, gate: fakeGate() }) });
  assert.equal(wired.timeoutMs, GROUP01_CUSTOMER_EMAIL_TIMEOUT_MS);
  assert.deepEqual(wired.schema.subject, { type: 'string', required: false });
  const out = await wired.handler({ clientId: C1, channel: 'email', body: 'Hi', subject: 'Invoice reminder' }, ctx(A));
  assert.equal(out.status, 'sent');
  assert.equal(t.sent[0].subject, 'Invoice reminder');
  const sms = await wired.handler({ clientId: C1, channel: 'sms', body: 'Hi' }, ctx(A));
  assert.equal(sms.status, 'not_implemented');
  assert.equal(t.sent.length, 1);

  const unwired = sendDefinition({ db: fakeDb(CLIENTS) });
  assert.equal(unwired.timeoutMs, GROUP01_WRITE_TIMEOUT_MS);
  assert.equal((await unwired.handler({ clientId: C1, channel: 'email', body: 'Hi' }, ctx(A))).status, 'not_implemented');
  await assert.rejects(() => wired.handler({ clientId: C1, channel: 'email', body: 'Hi', to: 'x@example.test' }, ctx(A)));
});

test('the registry asks for an approval first, and sends once only after a person approves', async () => {
  const approvals = new Map();
  const gate = {
    async gateAction(req) {
      const id = `ap-${approvals.size + 1}`;
      approvals.set(id, { id, companyId: req.companyId, action: req.action, status: 'pending', decidedBy: null, paramsSha256: req.context.paramsSha256, executed: false });
      return { status: 'pending', approval: { id } };
    },
    async readApproval(companyId, id) { const a = approvals.get(id); return a ? { ...a } : null; },
    async claimApproval(companyId, id) {
      const a = approvals.get(id);
      if (!a || a.status !== 'approved' || a.executed) return false;
      a.executed = true;
      return true;
    },
  };
  const registry = createToolRegistry({ gate, redact: (v) => v, audit: { record: async () => {} } });
  const t = fakeTransport();
  registry.register(sendDefinition({ db: fakeDb(CLIENTS), customerEmail: createCustomerEmailSend({ send: t.send, gate: fakeGate() }) }));
  const actor = { kind: 'agent', agentId: 'quotes', roleId: 'quote-follow-up', autonomy: 'auto' };
  const params = { clientId: C1, channel: 'email', subject: 'Following up on your quote', body: 'Hi' };
  const first = await registry.invoke({ companyId: A, toolId: 'customer_messages.send', params, actor });
  assert.equal(first.outcome, 'awaiting_approval');
  assert.equal(t.sent.length, 0, 'nothing is sent before the approval');
  approvals.get(first.approvalId).status = 'approved';
  approvals.get(first.approvalId).decidedBy = 'dashboard:owner-1';
  const second = await registry.invoke({ companyId: A, toolId: 'customer_messages.send', params, actor, approvalId: first.approvalId });
  assert.equal(second.outcome, 'executed');
  assert.equal(t.sent.length, 1);
  const third = await registry.invoke({ companyId: A, toolId: 'customer_messages.send', params, actor, approvalId: first.approvalId });
  assert.notEqual(third.outcome, 'executed');
  assert.equal(t.sent.length, 1, 'one approval sends once');
});
