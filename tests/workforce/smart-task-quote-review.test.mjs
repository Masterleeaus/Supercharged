import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ensureQuoteFollowUpReviewTask, QUOTE_FOLLOW_UP_REVIEW_TITLE } from '../../server/modules/business/quote-follow-up-review-task.mjs';
import { createBusinessActionPort } from '../../server/workforce/smart-tasks/business-actions.ts';
import { getTemplate } from '../../server/workforce/smart-tasks/templates.ts';
import { validateSmartTask } from '../../server/workforce/smart-tasks/validate.ts';

const companyId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const staffTaskId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const actor = 'owner';
const runKey = 'a'.repeat(64);
const day = '2026-12-18';
function database(options = {}) {
  let saved = null;
  const calls = [];
  return { calls, async query(sql, values) {
    calls.push({ sql, values });
    if (sql.includes('business_actor_role')) return { rows: [{ companyId: options.scope ?? companyId, role: options.role ?? 'owner', reviewDay: day }] };
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [{}] };
    if (sql.includes('FROM public.smart_task_effect_receipts')) return { rows: saved ? [saved] : [] };
    if (sql.includes('public.estimates')) return { rows: [{ companyId, count: String(options.count ?? 4) }] };
    if (sql.includes('INSERT INTO public.staff_tasks')) return { rows: [{ id: staffTaskId, companyId, kind: 'staff' }] };
    if (sql.includes('INSERT INTO public.smart_task_effect_receipts')) {
      if (options.failReceipt) throw Error('receipt write failed');
      saved = { companyId, effect: 'quote_follow_up_review', reviewDay: day, staffTaskId };
      return { rows: [saved] };
    }
    throw Error('Unexpected SQL');
  } };
}

test('quote review: staff task and receipt share the transaction and dedupe per company per day', async () => {
  const db = database();
  assert.deepEqual(await ensureQuoteFollowUpReviewTask(db, companyId, actor, runKey), { status: 'created', staffTaskId, reviewDay: day });
  assert.deepEqual(await ensureQuoteFollowUpReviewTask(db, companyId, actor, 'b'.repeat(64)), { status: 'existing', staffTaskId, reviewDay: day });
  const writes = db.calls.filter((c) => c.sql.includes('INSERT INTO'));
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0].values, [companyId, QUOTE_FOLLOW_UP_REVIEW_TITLE,
    'Follow up quotes sent at least 3 days ago that are still waiting for a customer answer. Count at creation: 4.']);
  assert.deepEqual(writes[1].values, [companyId, 'quote_follow_up_review', day, staffTaskId, actor, runKey]);
  const locks = db.calls.filter((c) => c.sql.includes('pg_advisory_xact_lock'));
  assert.deepEqual(locks[0].values, locks[1].values);
  assert.ok(db.calls.indexOf(locks[0]) < db.calls.indexOf(writes[0]));
  // The quote itself is never changed and nobody outside the business is contacted.
  assert.doesNotMatch(db.calls.map((c) => c.sql).join(' '), /UPDATE public\.estimates|messages|outbox/i);
});

test('quote review: nothing waiting or below the minimum skips writes; wrong tenant or role fails first', async () => {
  const empty = database({ count: 0 });
  assert.deepEqual(await ensureQuoteFollowUpReviewTask(empty, companyId, actor, runKey), { status: 'no_quotes', reviewDay: day });
  assert.ok(empty.calls.every((c) => !c.sql.includes('INSERT')));
  const few = database({ count: 2 });
  assert.deepEqual(await ensureQuoteFollowUpReviewTask(few, companyId, actor, runKey, 3), { status: 'below_threshold', reviewDay: day });
  assert.ok(few.calls.every((c) => !c.sql.includes('INSERT')));
  for (const opts of [{ scope: other }, { role: 'member' }, { role: 'deleted' }]) {
    const db = database(opts);
    await assert.rejects(ensureQuoteFollowUpReviewTask(db, companyId, actor, runKey), /authorization denied/);
    assert.equal(db.calls.length, 1);
  }
  for (const bad of [[other.slice(1), actor, runKey], [companyId, '', runKey], [companyId, actor, 'x'], [companyId, actor, runKey, 0]]) {
    const db = database();
    await assert.rejects(ensureQuoteFollowUpReviewTask(db, ...bad), TypeError);
    assert.equal(db.calls.length, 0);
  }
});

test('quote review: receipt failure propagates so the transaction owner rolls back the task', async () => {
  const db = database({ failReceipt: true });
  await assert.rejects(ensureQuoteFollowUpReviewTask(db, companyId, actor, runKey), /receipt write failed/);
  assert.equal(db.calls.filter((c) => c.sql.includes('COMMIT')).length, 0);
});

test('quote review: only the exact quote task intent is bound, with the trusted minimum', async () => {
  const db = database({ count: 2 });
  const port = createBusinessActionPort({
    minimumQuoteCount: 2,
    async withAuthorizedRead() { throw Error('Unexpected read port'); },
    async withAuthorizedWrite(_request, write) { return write(db, actor); },
  });
  const request = { companyId, taskId: 'quote-follow-up', runKey, stepId: 'task', action: 'staff_tasks.create',
    input: { title: QUOTE_FOLLOW_UP_REVIEW_TITLE, count: 2 }, idempotencyKey: runKey + '#task', approved: false };
  const good = await port.perform(request);
  assert.equal(good.ok, true);
  assert.equal(good.output.status, 'created');
  const before = db.calls.length;
  for (const patch of [
    { input: { title: 'Arbitrary task', count: 1 } }, { input: { title: 'Overdue invoices to review', count: 1 } },
    { input: { ...request.input, actorId: 'other' } }, { input: { title: request.input.title, count: 0 } },
    { approved: true }, { idempotencyKey: 'different' }, { companyId: 'nope' },
  ]) assert.equal((await port.perform({ ...request, ...patch })).ok, false);
  assert.equal(db.calls.length, before);
  // The quote title under another task cannot reach the quote effect, and the overdue effect refuses it.
  const overdue = await port.perform({ ...request, taskId: 'overdue-invoice-check' });
  assert.deepEqual(overdue, { ok: false, error: 'invalid_overdue_review_request', retryable: false });
});

test('quote template is valid, read-then-review, no model and no customer contact', () => {
  const template = getTemplate('quote-follow-up');
  assert.ok(template);
  assert.equal(validateSmartTask(template).ok, true);
  assert.deepEqual(template.steps.map((s) => s.kind === 'action' ? s.action : s.kind), ['quotes.outstanding_summary', 'stop_if', 'staff_tasks.create']);
  assert.ok(template.steps.every((s) => s.kind !== 'ai'));
});

test('quote review migration widens only the effect and title lists, and keeps rollback protected', () => {
  const up = readFileSync(new URL('../../migrations/0075_smart_task_quote_review.sql', import.meta.url), 'utf8');
  const down = readFileSync(new URL('../../migrations/0075_smart_task_quote_review.down.sql', import.meta.url), 'utf8');
  assert.match(up, /CHECK\(effect IN \('overdue_invoice_review','quote_follow_up_review'\)\)/);
  assert.equal((up.match(/'Quotes awaiting a customer answer'/g) || []).length, 2);
  assert.doesNotMatch(up, /GRANT|DISABLE ROW LEVEL SECURITY|NO FORCE/);
  assert.match(down, /ERRCODE='55000'/);
  assert.match(down, /effect='quote_follow_up_review'/);
  const journal = JSON.parse(readFileSync(new URL('../../migrations/meta/_journal.json', import.meta.url), 'utf8'));
  assert.ok(journal.entries.some((e) => e.tag === '0075_smart_task_quote_review'));
  const runner = readFileSync(new URL('../../scripts/run-safe-migration.mjs', import.meta.url), 'utf8');
  assert.match(runner, /0075_smart_task_quote_review\.sql/);
});
