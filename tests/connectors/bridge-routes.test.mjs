// Zapier, Make and n8n bridges end to end (#359): admin API, the signed-only public address, the lead inbox,
// and signed booking.created events out. Owner approved the public address on 2026-12-13, signed requests only.
// Run: node --test --experimental-transform-types tests/connectors/bridge-routes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { buildBridgeWiring } from '../../server/connectors/bridge/wiring.ts';
import { createBridgeRouter } from '../../server/connectors/bridge/routes.ts';
import { createBridgeInboundRouter } from '../../server/connectors/bridge/inbound-route.ts';
import { createMemoryBridgeRowStore, validateNewBridge } from '../../server/connectors/bridge/bridge-store.ts';
import { createMemoryLeadInboxStore } from '../../server/connectors/leads/intake-lead-store.ts';
import { signatureFor, verifyDelivery } from '../../server/connectors/bridge/signing.ts';
import { emitBridgeEvent, pinnedFetch, setBridgeEventSink } from '../../server/connectors/bridge/event-bus.ts';

const CO1 = '11111111-1111-4111-8111-111111111111';
const CO2 = '22222222-2222-4222-8222-222222222222';

// Seals by tagging with the company, so a row opened under another company fails, like the real SecretBox.
const box = {
  sealString: (plain, companyId) => `v1:${Buffer.from(`${companyId}|${plain}`).toString('base64')}`,
  openString: (sealed, companyId) => {
    const [ver, body] = sealed.split(':');
    const text = Buffer.from(body ?? '', 'base64').toString();
    const cut = text.indexOf('|');
    if (ver !== 'v1' || text.slice(0, cut) !== companyId) throw new Error('cannot open');
    return text.slice(cut + 1);
  },
};

const registry = {
  get: () => undefined,
  forCompany: async () => { throw new Error('not enabled'); },
  registered: () => [],
};

async function setup({ clock = { now: 1_800_000_000 } } = {}) {
  const leads = createMemoryLeadInboxStore();
  const delivered = [];
  const audit = [];
  const routeAudit = [];
  const wiring = buildBridgeWiring({
    rows: createMemoryBridgeRowStore(),
    box,
    leads,
    registry,
    resolveCredentials: async () => ({ type: 'none' }),
    audit: async (record) => { audit.push(record); },
    fetch: async (url, init) => { delivered.push({ url, init }); return new Response('{}', { status: 200 }); },
    nowSeconds: () => clock.now,
    routeAudit: (e) => routeAudit.push(e),
  });
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use(createBridgeInboundRouter(wiring.routeDeps));
  app.use(createBridgeRouter(wiring.routeDeps, {
    authenticate: (req, res, next) => {
      if (!req.get('x-test-user')) return res.status(401).json({ error: 'unauthenticated' });
      req.user = { id: req.get('x-test-user') };
      next();
    },
    requireAdmin: (req, res, next) => (req.get('x-test-role') === 'admin' ? next() : res.status(403).json({ error: 'forbidden' })),
    requireCompanyScope: (req, res, next) => {
      const c = req.get('x-test-company');
      if (c) res.locals.companyId = c;
      next();
    },
  }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = async (method, path, { body, company = CO1, role = 'admin', user = 'admin-1' } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (user) headers['x-test-user'] = user;
    if (role) headers['x-test-role'] = role;
    if (company) headers['x-test-company'] = company;
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const send = async (address, payload, { secret, ts = clock.now, signature, headers = {} } = {}) => {
    const raw = JSON.stringify(payload);
    const h = { 'content-type': 'application/json', ...headers };
    if (secret) {
      h['x-titan-timestamp'] = String(ts);
      h['x-titan-signature'] = signature ?? signatureFor(secret, ts, raw);
    }
    const res = await fetch(base + address, { method: 'POST', headers: h, body: raw });
    return { status: res.status, body: await res.json(), signature: h['x-titan-signature'] };
  };
  return { wiring, leads, delivered, audit, routeAudit, admin, send, clock, base, close: () => new Promise((r) => server.close(r)) };
}

const leadBridge = { label: 'Zapier leads', connectorId: 'supercharged', allowedActions: ['lead.create'], outboundUrl: 'https://hooks.zapier.com/hooks/catch/1/abc/', outboundEvents: ['booking.created'] };
const enquiry = { name: 'Sam Lee', email: 'Sam@Example.com', phone: '0412 345 678', message: 'Need a quote for a bond clean' };

test('an admin creates a bridge; the secret is shown once and never listed', async () => {
  const t = await setup();
  try {
    const created = await t.admin('POST', '/api/connectors/bridges', { body: leadBridge });
    assert.equal(created.status, 201);
    assert.ok(created.body.secret.length >= 32);
    assert.equal(created.body.address, `/api/bridge/${CO1}/${created.body.bridge.bridgeId}`);
    const listed = await t.admin('GET', '/api/connectors/bridges');
    assert.equal(listed.body.bridges.length, 1);
    assert.ok(!JSON.stringify(listed.body).includes(created.body.secret));
    assert.ok(!('secretSealed' in listed.body.bridges[0]));
    assert.deepEqual(t.routeAudit.map((e) => e.change), ['created']);
    assert.equal((await t.admin('GET', '/api/connectors/bridges', { company: CO2 })).body.bridges.length, 0, 'another company sees none');
  } finally {
    await t.close();
  }
});

test('admin routes need a signed-in admin with a company', async () => {
  const t = await setup();
  try {
    assert.equal((await t.admin('GET', '/api/connectors/bridges', { user: null })).status, 401);
    assert.equal((await t.admin('POST', '/api/connectors/bridges', { body: leadBridge, role: 'agent' })).status, 403);
    assert.equal((await t.admin('GET', '/api/connectors/lead-inbox', { company: null })).status, 403);
  } finally {
    await t.close();
  }
});

test('a signed lead.create puts one lead in the inbox, and a retried step returns the same lead', async () => {
  const t = await setup();
  try {
    const { body } = await t.admin('POST', '/api/connectors/bridges', { body: leadBridge });
    const first = await t.send(body.address, { action: 'lead.create', requestId: 'zap-run-1', input: enquiry }, { secret: body.secret });
    assert.equal(first.status, 200);
    assert.equal(first.body.result.created, true);
    t.clock.now += 5; // Zapier retries with a fresh timestamp, so a new signature.
    const retry = await t.send(body.address, { action: 'lead.create', requestId: 'zap-run-1', input: enquiry }, { secret: body.secret });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.result.created, false);
    assert.equal(retry.body.result.leadId, first.body.result.leadId);
    const inbox = await t.admin('GET', '/api/connectors/lead-inbox');
    assert.equal(inbox.body.leads.length, 1);
    assert.equal(inbox.body.leads[0].source, 'bridge');
    assert.equal(inbox.body.leads[0].email, 'sam@example.com');
    assert.equal((await t.admin('GET', '/api/connectors/lead-inbox', { company: CO2 })).body.leads.length, 0);
    assert.ok(t.audit.every((r) => !JSON.stringify(r).includes(body.secret)), 'the secret never reaches the audit');
  } finally {
    await t.close();
  }
});

test('unsigned, badly signed, stale and replayed requests are refused and create nothing', async () => {
  const t = await setup();
  try {
    const { body } = await t.admin('POST', '/api/connectors/bridges', { body: leadBridge });
    const payload = { action: 'lead.create', requestId: 'r-1', input: enquiry };
    assert.equal((await t.send(body.address, payload)).status, 401, 'no signature');
    assert.equal((await t.send(body.address, payload, { secret: 'x'.repeat(43) })).status, 401, 'wrong secret');
    assert.equal((await t.send(body.address, payload, { secret: body.secret, ts: t.clock.now - 600 })).status, 401, 'stale');
    assert.equal((await t.send(body.address, payload, { secret: body.secret, ts: t.clock.now + 600 })).status, 401, 'from the future');
    assert.equal(t.leads.all().length, 0);

    const ok = await t.send(body.address, payload, { secret: body.secret });
    assert.equal(ok.status, 200);
    const replay = await t.send(body.address, payload, { secret: body.secret, signature: ok.signature });
    assert.equal(replay.status, 401, 'the same signature twice');
    assert.equal(t.leads.all().length, 1);
  } finally {
    await t.close();
  }
});

test('a bridge only answers under its own company, and unknown ids look the same as bad signatures', async () => {
  const t = await setup();
  try {
    const { body } = await t.admin('POST', '/api/connectors/bridges', { body: leadBridge });
    const payload = { action: 'lead.create', requestId: 'r-2', input: enquiry };
    const wrongCompany = body.address.replace(CO1, CO2);
    const res = await t.send(wrongCompany, payload, { secret: body.secret });
    assert.equal(res.status, 401);
    assert.deepEqual(res.body, { ok: false, error: 'unauthorized' });
    assert.deepEqual((await t.send(`/api/bridge/not-a-company/${body.bridge.bridgeId}`, payload, { secret: body.secret })).body, { ok: false, error: 'unauthorized' });
    assert.deepEqual((await t.send(`/api/bridge/${CO1}/br_doesnotexist01`, payload, { secret: body.secret })).body, { ok: false, error: 'unauthorized' });
    assert.equal(t.leads.all().length, 0);
  } finally {
    await t.close();
  }
});

test('the body cannot pick a company, call an action the bridge lacks, or skip the request id', async () => {
  const t = await setup();
  try {
    const { body } = await t.admin('POST', '/api/connectors/bridges', { body: leadBridge });
    const s = { secret: body.secret };
    assert.equal((await t.send(body.address, { action: 'lead.create', requestId: 'a', input: enquiry, companyId: CO2 }, s)).body.error, 'company_scope_not_allowed');
    t.clock.now += 1;
    assert.equal((await t.send(body.address, { action: 'job.delete', requestId: 'b', input: {} }, s)).status, 403);
    t.clock.now += 1;
    assert.equal((await t.send(body.address, { action: 'lead.create', input: enquiry }, s)).body.error, 'request_id_required');
    t.clock.now += 1;
    const bad = await t.send(body.address, { action: 'lead.create', requestId: 'c', input: { name: '', message: 'hi' } }, s);
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, 'validation');
    assert.ok(bad.body.errors.some((e) => e.path === 'name'));
    assert.equal(t.leads.all().length, 0);
  } finally {
    await t.close();
  }
});

test('booking.created goes out signed, only to that company\'s bridges that asked for it', async () => {
  const t = await setup();
  try {
    const one = await t.admin('POST', '/api/connectors/bridges', { body: leadBridge });
    await t.admin('POST', '/api/connectors/bridges', { body: { ...leadBridge, outboundUrl: 'https://hook.eu1.make.com/other' }, company: CO2 });
    await t.admin('POST', '/api/connectors/bridges', { body: { label: 'Leads only', connectorId: 'supercharged', allowedActions: ['lead.create'] } });

    await t.wiring.sink(CO1, 'booking.created', { bookingId: 'b-1', startsAt: '2026-12-20T00:00:00.000Z' });
    assert.equal(t.delivered.length, 1);
    const sent = t.delivered[0];
    assert.equal(sent.url, leadBridge.outboundUrl);
    const headers = sent.init.headers;
    assert.equal(headers['x-titan-event'], 'booking.created');
    const verified = verifyDelivery({
      secret: one.body.secret,
      rawBody: sent.init.body,
      timestampHeader: headers['x-titan-timestamp'],
      signatureHeader: headers['x-titan-signature'],
      nowSeconds: t.clock.now,
    });
    assert.equal(verified.ok, true, 'the scenario can check the signature with the same secret');
    assert.equal(JSON.parse(sent.init.body).data.bookingId, 'b-1');
  } finally {
    await t.close();
  }
});

test('removing a bridge stops both directions', async () => {
  const t = await setup();
  try {
    const { body } = await t.admin('POST', '/api/connectors/bridges', { body: leadBridge });
    assert.equal((await t.admin('DELETE', `/api/connectors/bridges/${body.bridge.bridgeId}`)).status, 204);
    assert.equal((await t.admin('DELETE', `/api/connectors/bridges/${body.bridge.bridgeId}`)).status, 404);
    assert.equal((await t.send(body.address, { action: 'lead.create', requestId: 'z', input: enquiry }, { secret: body.secret })).status, 401);
    await t.wiring.sink(CO1, 'booking.created', { bookingId: 'b-2' });
    assert.equal(t.delivered.length, 0);
  } finally {
    await t.close();
  }
});

test('bridge settings are checked before saving', () => {
  const known = (id) => (id === 'supercharged' ? ['lead.create'] : null);
  const bad = validateNewBridge({ ...leadBridge, outboundUrl: 'http://example.com/hook' }, known);
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.path === 'outboundUrl'));
  assert.equal(validateNewBridge({ ...leadBridge, connectorId: 'nope' }, known).ok, false);
  assert.equal(validateNewBridge({ ...leadBridge, allowedActions: ['lead.delete'] }, known).ok, false);
  assert.equal(validateNewBridge({ ...leadBridge, outboundUrl: null }, known).ok, false, 'events need an address');
  assert.equal(validateNewBridge({ ...leadBridge, secret: 'mine' }, known).ok, false, 'no caller-chosen secret');
  assert.equal(validateNewBridge(leadBridge, known).ok, true);
  assert.equal(validateNewBridge({ ...leadBridge, outboundEvents: ['booking.created', 'message.received'] }, known).ok, true);
  const notYet = validateNewBridge({ ...leadBridge, outboundEvents: ['job.completed'] }, known);
  assert.equal(notYet.ok, false, 'events Supercharged never raises cannot be subscribed to');
  assert.ok(notYet.errors.some((e) => /not available yet/.test(e.message)));
});

test('emitBridgeEvent never throws and never waits, whatever the sink does', async () => {
  setBridgeEventSink(async () => { throw new Error('down'); });
  assert.doesNotThrow(() => emitBridgeEvent(CO1, 'booking.created', {}));
  setBridgeEventSink(() => { throw new Error('sync'); });
  assert.doesNotThrow(() => emitBridgeEvent(CO1, 'booking.created', {}));
  setBridgeEventSink(null);
  assert.doesNotThrow(() => emitBridgeEvent(CO1, 'booking.created', {}));
});

test('deliveries go through the pinned client without following redirects', async () => {
  const calls = [];
  const fetchLike = pinnedFetch(async (req) => { calls.push(req); return { status: 204, headers: {}, body: '' }; }, 1234);
  const res = await fetchLike('https://hooks.zapier.com/x', { method: 'POST', headers: { 'x-titan-event': 'booking.created' }, body: '{}' });
  assert.equal(res.status, 204);
  assert.equal(calls[0].redirect, 'manual');
  assert.equal(calls[0].timeoutMs, 1234);
  assert.equal(calls[0].headers['x-titan-event'], 'booking.created');
  await assert.rejects(fetchLike('https://hooks.zapier.com/x', { method: 'GET' }));
});
