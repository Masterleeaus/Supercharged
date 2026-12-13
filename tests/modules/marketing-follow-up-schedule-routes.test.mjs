// Follow-up schedule admin API (#361): guards, company from the session only, validation, reset and audit.
// Run: node --test --experimental-transform-types tests/modules/marketing-follow-up-schedule-routes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createMemoryScheduleStore } from '../../server/modules/marketing/workflows/follow-up-schedule-store.ts';
import { DEFAULT_SCHEDULES } from '../../server/modules/marketing/workflows/follow-up-schedule.ts';
import { createFollowUpScheduleRouter, FOLLOW_UP_SCHEDULES_PATH } from '../../server/modules/marketing/workflows/follow-up-schedule-routes.ts';

const CO1 = '11111111-1111-4111-8111-111111111111';
const CO2 = '22222222-2222-4222-8222-222222222222';

async function setup({ store = createMemoryScheduleStore() } = {}) {
  const audit = [];
  const app = express();
  app.use(express.json());
  app.use(createFollowUpScheduleRouter({ store, audit: async (e) => audit.push(e) }, {
    authenticate: (req, res, next) => {
      if (!req.get('x-test-user')) return res.status(401).json({ error: 'unauthenticated' });
      req.user = { id: req.get('x-test-user') };
      next();
    },
    requireAdmin: (req, res, next) => (req.get('x-test-role') === 'admin' ? next() : res.status(403).json({ error: 'forbidden' })),
    // Stands in for requireCompanyScope: the company comes from the verified session, here a test header.
    requireCompanyScope: (req, res, next) => {
      const c = req.get('x-test-company');
      if (c) res.locals.companyId = c;
      next();
    },
  }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { body, user = 'u1', role = 'admin', company = CO1 } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (user) headers['x-test-user'] = user;
    if (role) headers['x-test-role'] = role;
    if (company) headers['x-test-company'] = company;
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { call, audit, close: () => new Promise((r) => server.close(r)) };
}

const edit = { steps: [{ afterHours: 24, kind: 'reminder' }, { afterHours: 96, kind: 'reminder' }], escalateAfterAttempts: 2, expireAfterHours: 336 };

test('signed-out, non-admin and company-less requests are refused', async () => {
  const t = await setup();
  try {
    assert.equal((await t.call('GET', FOLLOW_UP_SCHEDULES_PATH, { user: null })).status, 401);
    assert.equal((await t.call('GET', FOLLOW_UP_SCHEDULES_PATH, { role: 'agent' })).status, 403);
    assert.equal((await t.call('PUT', `${FOLLOW_UP_SCHEDULES_PATH}/quote`, { role: 'agent', body: edit })).status, 403);
    assert.equal((await t.call('GET', FOLLOW_UP_SCHEDULES_PATH, { company: null })).status, 403);
  } finally {
    await t.close();
  }
});

test('a new company sees the defaults; an edit is saved for that company only', async () => {
  const t = await setup();
  try {
    const first = await t.call('GET', FOLLOW_UP_SCHEDULES_PATH);
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.schedules, DEFAULT_SCHEDULES);
    assert.deepEqual(first.body.edited, { quote: false, invoice: false, lead: false });

    // A company id in the body is ignored; the session decides.
    const put = await t.call('PUT', `${FOLLOW_UP_SCHEDULES_PATH}/quote`, { body: { ...edit, companyId: CO2 } });
    assert.equal(put.status, 200);
    assert.deepEqual(put.body.schedule.steps, edit.steps);
    assert.equal(put.body.schedule.expireAfterHours, 336);

    const mine = await t.call('GET', FOLLOW_UP_SCHEDULES_PATH);
    assert.deepEqual(mine.body.schedules.quote.steps, edit.steps);
    assert.equal(mine.body.edited.quote, true);
    const theirs = await t.call('GET', FOLLOW_UP_SCHEDULES_PATH, { company: CO2 });
    assert.deepEqual(theirs.body.schedules.quote, DEFAULT_SCHEDULES.quote);
    assert.deepEqual(t.audit, [{ companyId: CO1, actorId: 'u1', kind: 'quote', change: 'saved' }]);
  } finally {
    await t.close();
  }
});

test('a bad schedule is refused with every error listed and nothing changes', async () => {
  const t = await setup();
  try {
    const bad = await t.call('PUT', `${FOLLOW_UP_SCHEDULES_PATH}/lead`, {
      body: { steps: [{ afterHours: 48, kind: 'payment_demand' }, { afterHours: 24, kind: 'reminder' }], escalateAfterAttempts: 0, expireAfterHours: 10 },
    });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, 'validation');
    assert.ok(bad.body.errors.length >= 4, bad.body.errors.join('; '));
    assert.deepEqual((await t.call('GET', FOLLOW_UP_SCHEDULES_PATH)).body.schedules.lead, DEFAULT_SCHEDULES.lead);
    assert.equal((await t.call('PUT', `${FOLLOW_UP_SCHEDULES_PATH}/lead`, { body: [1] })).status, 400);
    assert.equal((await t.call('PUT', `${FOLLOW_UP_SCHEDULES_PATH}/payroll`, { body: edit })).status, 404);
    assert.equal(t.audit.length, 0);
  } finally {
    await t.close();
  }
});

test('reset goes back to the default for one kind', async () => {
  const t = await setup();
  try {
    await t.call('PUT', `${FOLLOW_UP_SCHEDULES_PATH}/quote`, { body: edit });
    const reset = await t.call('DELETE', `${FOLLOW_UP_SCHEDULES_PATH}/quote`);
    assert.equal(reset.status, 200);
    assert.deepEqual(reset.body.schedule, DEFAULT_SCHEDULES.quote);
    assert.equal((await t.call('GET', FOLLOW_UP_SCHEDULES_PATH)).body.edited.quote, false);
    assert.deepEqual(t.audit.map((a) => a.change), ['saved', 'reset']);
  } finally {
    await t.close();
  }
});

test('a store failure answers 503 with a fixed message', async () => {
  const broken = { get: async () => { throw new Error('db down: secret detail'); }, put: async () => {}, remove: async () => {} };
  const t = await setup({ store: broken });
  try {
    const out = await t.call('GET', FOLLOW_UP_SCHEDULES_PATH);
    assert.equal(out.status, 503);
    assert.ok(!JSON.stringify(out.body).includes('secret detail'));
  } finally {
    await t.close();
  }
});
