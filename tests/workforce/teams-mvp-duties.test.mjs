/**
 * MVP Agent Team duties (#489). Pure: runs without installed packages.
 * Run: node --test --experimental-transform-types tests/workforce/teams-mvp-duties.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const { MVP_TEAM_DUTIES } = await import('../../server/workforce/capabilities/mvp-teams.ts');
const duties = await import('../../server/workforce/teams/mvp-duties.ts');

const CO = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-18T12:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const hoursAgo = (n) => new Date(NOW.getTime() - n * 3_600_000).toISOString();

test('duty ids are the MVP plan duties for their teams', () => {
  const planned = new Map(MVP_TEAM_DUTIES.map((d) => [d.dutyId, d.team]));
  assert.equal(planned.get('quiet-quote-follow-up'), 'sales');
  assert.equal(planned.get('stale-booking-sweep'), 'operations');
  assert.equal(planned.get('overdue-reminders'), 'finance-admin');
  assert.equal(planned.get('weekly-reconciliation'), 'finance-admin');
});

test('quiet quotes: only sent quotes past the quiet period are drafted for approval', () => {
  const r = duties.quietQuoteFollowUp({
    companyId: CO,
    now: NOW,
    estimates: [
      { id: 'e1', companyId: CO, customerName: 'Ana', status: 'sent', sentAt: daysAgo(5), totalCents: 25000 },
      { id: 'e2', companyId: CO, customerName: 'Ben', status: 'sent', sentAt: daysAgo(1), totalCents: 9900 },
      { id: 'e3', companyId: CO, customerName: 'Cy', status: 'accepted', sentAt: daysAgo(9), totalCents: 100 },
    ],
  });
  assert.equal(r.drafts.length, 1);
  const [d] = r.drafts;
  assert.equal(d.recordId, 'e1');
  assert.equal(d.kind, 'customer_message');
  assert.equal(d.status, 'draft');
  assert.equal(d.requiresApproval, true);
  assert.equal(d.wording, 'template');
  assert.match(d.body, /250\.00/);
  assert.deepEqual(r.skipped, []);
});

test('other-company rows are refused, not drafted', () => {
  const r = duties.quietQuoteFollowUp({
    companyId: CO,
    now: NOW,
    estimates: [{ id: 'x1', companyId: OTHER, customerName: 'Eve', status: 'sent', sentAt: daysAgo(10), totalCents: 500 }],
  });
  assert.deepEqual(r.drafts, []);
  assert.deepEqual(r.skipped, [{ recordId: 'x1', reason: 'other_company' }]);
});

test('bad dates and amounts are skipped with a reason', () => {
  const r = duties.quietQuoteFollowUp({
    companyId: CO,
    now: NOW,
    estimates: [
      { id: 'd1', companyId: CO, customerName: 'A', status: 'sent', sentAt: 'not a date', totalCents: 500 },
      { id: 'd2', companyId: CO, customerName: 'B', status: 'sent', sentAt: daysAgo(10), totalCents: -5 },
    ],
  });
  assert.deepEqual(r.drafts, []);
  assert.deepEqual(r.skipped, [
    { recordId: 'd1', reason: 'invalid_date' },
    { recordId: 'd2', reason: 'invalid_amount' },
  ]);
});

test('stale bookings: unconfirmed past the window become an internal staff task', () => {
  const r = duties.staleBookingSweep({
    companyId: CO,
    now: NOW,
    bookings: [
      { id: 'b1', companyId: CO, customerName: 'Dee', status: 'requested', requestedAt: hoursAgo(30) },
      { id: 'b2', companyId: CO, customerName: 'Fay', status: 'requested', requestedAt: hoursAgo(2) },
      { id: 'b3', companyId: CO, customerName: 'Gus', status: 'confirmed', requestedAt: hoursAgo(99) },
    ],
  });
  assert.equal(r.drafts.length, 1);
  assert.equal(r.drafts[0].recordId, 'b1');
  assert.equal(r.drafts[0].kind, 'staff_task');
  assert.equal(r.drafts[0].requiresApproval, false);
  assert.equal(r.drafts[0].body, null);
});

test('overdue reminders use the unpaid balance after partial payments', () => {
  const r = duties.overdueReminders({
    companyId: CO,
    now: NOW,
    invoices: [
      { id: 'i1', companyId: CO, customerName: 'Hal', dueDate: daysAgo(10), totalCents: 10000 },
      { id: 'i2', companyId: CO, customerName: 'Ivy', dueDate: daysAgo(10), totalCents: 5000 },
      { id: 'i3', companyId: CO, customerName: 'Jo', dueDate: daysAgo(-7), totalCents: 8000 },
      { id: 'i4', companyId: CO, customerName: 'Kit', dueDate: null, totalCents: 8000 },
    ],
    payments: [
      { id: 'p1', companyId: CO, invoiceId: 'i1', amountCents: 4000 },
      { id: 'p2', companyId: CO, invoiceId: 'i2', amountCents: 5000 },
      { id: 'p3', companyId: OTHER, invoiceId: 'i1', amountCents: 9999 },
    ],
  });
  assert.deepEqual(r.drafts.map((d) => d.recordId), ['i1']);
  assert.match(r.drafts[0].summary, /60\.00 unpaid/);
  assert.equal(r.drafts[0].requiresApproval, true);
  assert.deepEqual(r.skipped, [{ recordId: 'p3', reason: 'other_company' }]);
});

test('reconciliation flags overpaid invoices for approval and moves no money', () => {
  const r = duties.weeklyReconciliation({
    companyId: CO,
    invoices: [
      { id: 'r1', companyId: CO, customerName: 'Lu', dueDate: null, totalCents: 1000 },
      { id: 'r2', companyId: CO, customerName: 'Mo', dueDate: null, totalCents: 1000 },
    ],
    payments: [
      { id: 'q1', companyId: CO, invoiceId: 'r1', amountCents: 1500 },
      { id: 'q2', companyId: CO, invoiceId: 'r2', amountCents: 1000 },
    ],
  });
  assert.deepEqual(r.drafts.map((d) => [d.recordId, d.kind, d.requiresApproval]), [['r1', 'staff_task', true]]);
  assert.match(r.drafts[0].summary, /5\.00 above/);
});

test('no model configured: template kept, status not_configured, no failure', async () => {
  const base = duties.quietQuoteFollowUp({
    companyId: CO,
    now: NOW,
    estimates: [{ id: 'e1', companyId: CO, customerName: 'Ana', status: 'sent', sentAt: daysAgo(5), totalCents: 100 }],
  });
  const out = await duties.addModelWording(base, null, { runId: 'run-1', nextCallId: () => '33333333-3333-4333-8333-333333333333' });
  assert.equal(out.wordingStatus, 'not_configured');
  assert.equal(out.drafts[0].wording, 'template');
  assert.match(out.drafts[0].body, /Hello Ana/);
});

test('staff-only results never call the model', async () => {
  const base = staleOnly();
  let calls = 0;
  const out = await duties.addModelWording(base, { complete: async () => { calls += 1; return { ok: true, text: 'x', usage: null }; } }, { runId: 'r', nextCallId: () => '33333333-3333-4333-8333-333333333333' });
  assert.equal(calls, 0);
  assert.equal(out.wordingStatus, 'not_requested');
});

function staleOnly() {
  return duties.staleBookingSweep({
    companyId: CO,
    now: NOW,
    bookings: [{ id: 'b1', companyId: CO, customerName: 'Dee', status: 'requested', requestedAt: hoursAgo(30) }],
  });
}

test('model wording used when the provider returns text within the request limits', async () => {
  const base = duties.quietQuoteFollowUp({
    companyId: CO,
    now: NOW,
    estimates: [{ id: 'e1', companyId: CO, customerName: 'Ana', status: 'sent', sentAt: daysAgo(5), totalCents: 100 }],
  });
  const seen = [];
  let n = 0;
  const provider = {
    complete: async (req) => { seen.push(req); return { ok: true, text: '  Hi Ana, checking in on our quote. [Draft: review before sending]  ', usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } }; },
  };
  const out = await duties.addModelWording(base, provider, { runId: 'run-1', nextCallId: () => `33333333-3333-4333-8333-33333333333${n++}` });
  assert.equal(out.wordingStatus, 'used');
  assert.equal(out.drafts[0].wording, 'model');
  assert.equal(out.drafts[0].body, 'Hi Ana, checking in on our quote. [Draft: review before sending]');
  assert.equal(seen[0].companyId, CO);
  assert.equal(seen[0].runId, 'run-1');
  assert.ok(seen[0].maxOutputTokens <= 300);
});

test('provider refusal, error, or empty text keeps the template and reports unavailable', async () => {
  const base = duties.quietQuoteFollowUp({
    companyId: CO,
    now: NOW,
    estimates: [{ id: 'e1', companyId: CO, customerName: 'Ana', status: 'sent', sentAt: daysAgo(5), totalCents: 100 }],
  });
  const ctx = { runId: 'run-1', nextCallId: () => '33333333-3333-4333-8333-333333333333' };
  const refused = await duties.addModelWording(base, { complete: async () => ({ ok: false, reason: 'budget_exhausted' }) }, ctx);
  assert.equal(refused.wordingStatus, 'unavailable');
  assert.equal(refused.drafts[0].wording, 'template');
  const thrown = await duties.addModelWording(base, { complete: async () => { throw new Error('down'); } }, ctx);
  assert.equal(thrown.wordingStatus, 'unavailable');
  const empty = await duties.addModelWording(base, { complete: async () => ({ ok: true, text: '   ', usage: null }) }, ctx);
  assert.equal(empty.drafts[0].wording, 'template');
  assert.equal(empty.wordingStatus, 'unavailable');
});
