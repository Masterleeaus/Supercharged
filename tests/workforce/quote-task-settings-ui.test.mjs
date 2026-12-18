import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkedOverdueChange, checkedOverdueConfiguration, checkedOverdueTask, nextOverdueAction, overdueChangePayload } from '../../client/src/lib/overdue-task-settings.ts';
import { QUOTE_TASK_PATH, QUOTE_HISTORY_PATH, QUOTE_CONFIGURATION_PATH, checkedQuoteTask, checkedQuoteHistory, quoteMinimumPayload } from '../../client/src/lib/quote-task-settings.ts';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const unconfigured = { companyId: A, taskId: 'quote-follow-up', state: 'not_configured', revision: null, version: null, scheduleRegistered: false, timezone: null, at: '09:30', minimumCount: 1, customerContact: false, rolloutEnabled: true };
const active = { ...unconfigured, state: 'active', revision: 2, version: '1.0.0', scheduleRegistered: true, timezone: 'Australia/Melbourne' };
const paused = { ...active, state: 'paused', revision: 3, scheduleRegistered: false, timezone: null };
const parse = (v) => checkedQuoteTask({ data: v }, A);

test('quote card reads only the quote task, and never accepts the overdue task in its place', () => {
  assert.equal(QUOTE_TASK_PATH, '/api/desk/business/smart-tasks/quote-follow-up');
  assert.equal(QUOTE_HISTORY_PATH, QUOTE_TASK_PATH + '/history');
  assert.equal(QUOTE_CONFIGURATION_PATH, QUOTE_TASK_PATH + '/configuration');
  assert.equal(parse(active).at, '09:30');
  for (const patch of [{ taskId: 'overdue-invoice-check' }, { at: '09:00' }, { companyId: B }, { customerContact: true }, { revision: 0 }])
    assert.throws(() => parse({ ...active, ...patch }), /could not be verified/);
  // The overdue reader refuses a quote payload too.
  assert.throws(() => checkedOverdueTask({ data: active }, A), /could not be verified/);
  assert.throws(() => checkedOverdueTask({ data: active }, A, 'anything-else'), /could not be verified/);
});

test('enable and pause carry the exact revision and keep the quote task through the change check', () => {
  const start = parse(unconfigured);
  assert.equal(nextOverdueAction(start), 'activate');
  const body = overdueChangePayload(start, parse(unconfigured));
  assert.deepEqual(body, { action: 'activate', expectedRevision: null, confirmed: true });
  assert.equal(checkedOverdueChange({ data: active }, start, body).taskId, 'quote-follow-up');
  assert.throws(() => checkedOverdueChange({ data: { ...active, taskId: 'overdue-invoice-check', at: '09:00' } }, start, body), /could not be verified/);
  assert.deepEqual(overdueChangePayload(parse(active), parse(active)), { action: 'pause', expectedRevision: 2 });
  assert.equal(nextOverdueAction(parse({ ...unconfigured, rolloutEnabled: false })), null);
  assert.equal(nextOverdueAction(parse({ ...active, rolloutEnabled: false })), 'pause');
});

test('the minimum is saved only while not running, for a fresh matching view and a real change', () => {
  const view = parse(paused);
  assert.deepEqual(quoteMinimumPayload(view, parse(paused), 4), { minimumCount: 4, expectedRevision: 3, confirmed: true });
  assert.deepEqual(quoteMinimumPayload(parse(unconfigured), parse(unconfigured), 2), { minimumCount: 2, expectedRevision: null, confirmed: true });
  for (const [confirmed, fresh, n] of [[parse(active), parse(active), 4], [view, parse({ ...paused, revision: 4 }), 4], [view, view, 1], [view, view, 0], [view, view, 1001], [view, view, 2.5]])
    assert.throws(() => quoteMinimumPayload(confirmed, fresh, n), /could not be verified/);
  const saved = checkedOverdueConfiguration({ data: { ...paused, revision: 4, version: '1.0.1', minimumCount: 4 } }, view, 4);
  assert.equal(saved.minimumCount, 4);
});

test('quote history refuses another task or company', () => {
  const run = { runRef: 'a'.repeat(64), version: '1.0.0', phase: 'completed', createdAt: '2026-12-18T00:00:00.000Z', updatedAt: '2026-12-18T00:00:01.000Z' };
  assert.equal(checkedQuoteHistory({ data: { companyId: A, taskId: 'quote-follow-up', runs: [run] } }, A).length, 1);
  assert.throws(() => checkedQuoteHistory({ data: { companyId: A, taskId: 'overdue-invoice-check', runs: [run] } }, A), /could not be verified/);
  assert.throws(() => checkedQuoteHistory({ data: { companyId: B, taskId: 'quote-follow-up', runs: [run] } }, A), /could not be verified/);
});

test('the Smart Tasks settings page shows the quote card, with no customer contact or model wording', () => {
  const page = readFileSync(new URL('../../client/src/components/settings/SmartTaskSettings.tsx', import.meta.url), 'utf8');
  assert.match(page, /<QuoteFollowUpSettings key=\{"quote:"\+active\.id\+":"\+actorId\} companyId=\{active\.id\} actorId=\{actorId\}\/>/);
  const card = readFileSync(new URL('../../client/src/components/settings/QuoteFollowUpSettings.tsx', import.meta.url), 'utf8');
  assert.match(card, /No customer messages, payments or AI usage/);
  assert.doesNotMatch(card, /messages\.send|[^.e]fetch\(/);
});
