import test from 'node:test';
import assert from 'node:assert/strict';
import { answerCustomerRead, customerCountDefinition, readCustomerCount, CUSTOMER_COUNT_TOOL } from '../../server/intelligence/assistant-customer-read.ts';
import { createToolRegistry } from '../../server/workforce/runtime/tool-registry.ts';
import express from 'express';
import { registerAssistantReadRoutes } from '../../server/routes/core/assistant-read-routes.ts';

const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002';
const context = { companyId: A, actorId: 'member-a', purpose: 'assistant', nowMs: 100 };
function setup(policy) {
  const events = [], reads = [];
  const deny = async () => { throw Error('approval must not run for this test'); };
  const registry = createToolRegistry({ gate: { gateAction: deny, readApproval: deny, claimApproval: deny }, audit: { record: e => { events.push(e); } }, redact: v => v, companyPolicy: policy });
  registry.register(customerCountDefinition(async company => { reads.push(company); return company === A ? 3 : 1; }));
  return { registry, reads, events };
}
test('canonical count requires pinned tenant and validated aggregate', async () => {
  const db = { async query(sql, args) {
    assert.match(sql, /FROM public\.clients WHERE company_id=\$1::uuid/);
    assert.match(sql, /current_setting\('app.company_id',true\)/);
    assert.deepEqual(args, [A]); return { rows: [{ tenant: A, count: '3' }] };
  } };
  assert.equal(await readCustomerCount(db, A), 3);
  for (const row of [{ tenant: B, count: '3' }, { tenant: A, count: '-1' }, { tenant: A, count: '9007199254740992' }]) await assert.rejects(readCustomerCount({ query: async () => ({ rows: [row] }) }, A), /unavailable/);
});
test('real registry answers exact requests through policy and audit, without model', async () => {
  const { registry, reads, events } = setup();
  assert.deepEqual(await answerCustomerRead(registry, context, 'How many customers do I have?'), { kind: 'answer', text: 'Your company has 3 customers.', count: 3, source: 'clients' });
  assert.deepEqual(reads, [A]);
  assert.ok(events.some(e => e.data?.actorId === context.actorId && e.companyId === A));
  assert.equal((await answerCustomerRead(registry, { ...context, companyId: B }, 'customer count')).count, 1);
  assert.deepEqual(reads, [A, B]);
  assert.deepEqual(await answerCustomerRead(registry, context, 'count customers and delete them'), { kind: 'unsupported' });
  assert.deepEqual(await answerCustomerRead(null, context, 'customer count'), { kind: 'unavailable' });
  assert.deepEqual(reads, [A, B]);
});
test('native denial prevents the read', async () => {
  const { registry, reads } = setup({ deniedTools: [CUSTOMER_COUNT_TOOL] });
  assert.deepEqual(await answerCustomerRead(registry, context, 'customer count'), { kind: 'unavailable' });
  assert.deepEqual(reads, []);
});
test('mounted route checks authentication, membership and strict body before reading', async () => {
  const { registry, reads } = setup();
  const app = express(); app.use(express.json());
  registerAssistantReadRoutes(app, { registry,
    authenticate(req, res, next) {
      if (!req.headers.authorization) return res.sendStatus(401);
      req.userId = context.actorId; req.user = { id: context.actorId, companyId: A }; next();
    },
    requireMember(req, res, next) { if (req.headers.authorization === 'revoked') return res.sendStatus(403); next(); },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/api/desk/assistant/read';
    const send = (body, authorization) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) }, body: JSON.stringify(body) });
    assert.equal((await send({ text: 'customer count' })).status, 401);
    assert.equal((await send({ text: 'customer count' }, 'revoked')).status, 403);
    assert.equal((await send({ text: 'customer count', companyId: B }, 'valid')).status, 400);
    assert.deepEqual(reads, []);
    const ok = await send({ text: 'customer count' }, 'valid');
    assert.equal(ok.status, 200); assert.equal(ok.headers.get('cache-control'), 'no-store');
    assert.equal((await ok.json()).data.count, 3);
    assert.deepEqual(reads, [A]);
  } finally { await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())); }
});
// Issue 474: a question the verified reads cannot answer may become a bounded model draft.
test('mounted route asks the model fallback only for unsupported questions', async () => {
  const { registry, reads } = setup();
  const drafts = [];
  let next = { kind: 'draft', text: 'A short draft.' };
  const app = express(); app.use(express.json());
  registerAssistantReadRoutes(app, { registry,
    fallback: { async draft(ctx, text) { drafts.push({ ctx, text }); return next; } },
    authenticate(req, res, next) { req.userId = context.actorId; req.user = { id: context.actorId, companyId: A }; next(); },
    requireMember(req, res, next) { next(); },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/api/desk/assistant/read';
    const send = text => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    const verified = await send('customer count');
    assert.equal((await verified.json()).data.kind, 'answer');
    assert.deepEqual(drafts, [], 'a verified answer never reaches the model');
    const drafted = await send('Draft a thank-you note');
    assert.equal(drafted.status, 200); assert.equal(drafted.headers.get('cache-control'), 'no-store');
    assert.deepEqual((await drafted.json()).data, { kind: 'draft', text: 'A short draft.' });
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0].text, 'Draft a thank-you note');
    assert.equal(drafts[0].ctx.companyId, A); assert.equal(drafts[0].ctx.actorId, context.actorId);
    next = { kind: 'unsupported' };
    assert.deepEqual((await (await send('Help me')).json()).data, { kind: 'unsupported' });
    next = { kind: 'unavailable' };
    assert.equal((await send('Help me')).status, 503);
    assert.deepEqual(reads, [A]);
  } finally { await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())); }
});
