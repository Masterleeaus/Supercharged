import test from 'node:test';
import assert from 'node:assert/strict';
import { countOutstandingQuotes } from '../../server/modules/business/quote-outstanding.mjs';
import { createBusinessActionPort } from '../../server/workforce/smart-tasks/business-actions.ts';

const companyId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function db(rows) {
  return { calls: [], async query(sql, values) {
    this.calls.push({ sql, values });
    return { rows, rowCount: rows.length };
  } };
}
function request(patch = {}) {
  return { companyId, taskId: 'quote-follow-up', runKey: 'run', stepId: 'outstanding',
    action: 'quotes.outstanding_summary', input: {}, idempotencyKey: 'run#outstanding', approved: false, ...patch };
}

test('quote count is pinned to the company, reads only sent unexpired estimates at least three days old and writes nothing', async () => {
  const store = db([{ companyId, count: '3' }]);
  assert.deepEqual(await countOutstandingQuotes(store, companyId), { count: 3 });
  assert.equal(store.calls.length, 1);
  const { sql, values } = store.calls[0];
  assert.deepEqual(values, [companyId]);
  assert.match(sql, /FROM scope LEFT JOIN public\.estimates q/);
  assert.match(sql, /q\.company_id=\$1 AND q\.company_id=scope\.company_id/);
  assert.match(sql, /current_setting\('app\.company_id',true\)/);
  assert.match(sql, /q\.status='sent'/);
  assert.match(sql, /q\.expires_at IS NOT NULL AND q\.expires_at>now\(\)/);
  assert.doesNotMatch(sql, /q\.expires_at IS NULL OR/);
  assert.match(sql, /q\.sent_at IS NOT NULL AND q\.sent_at<=now\(\)-make_interval\(days=>3\)/);
  assert.doesNotMatch(sql, /q\.updated_at/);
  assert.doesNotMatch(sql, /\b(?:INSERT|UPDATE|DELETE)\b/);
});

test('a sent quote with no expiry is excluded from the outstanding count', async () => {
  const store = db([{ companyId, count: '0' }]);
  assert.deepEqual(await countOutstandingQuotes(store, companyId), { count: 0 });
  const { sql } = store.calls[0];
  // The no-expiry row must fail the predicate: NULL expires_at makes "IS NOT NULL" false, so it is not counted.
  assert.match(sql, /AND q\.expires_at IS NOT NULL AND q\.expires_at>now\(\)/);
  assert.doesNotMatch(sql, /expires_at IS NULL/);
});

test('zero outstanding quotes is a verified zero, not a missing read', async () => {
  assert.deepEqual(await countOutstandingQuotes(db([{ companyId, count: '0' }]), companyId), { count: 0 });
});

test('a read for another company, a missing pin or a corrupt count fails closed', async () => {
  for (const rows of [
    [],
    [{ companyId: null, count: '0' }],
    [{ companyId: other, count: '2' }],
    [{ companyId, count: '-1' }],
    [{ companyId, count: 'x' }],
    [{ companyId, count: null }],
    [{ companyId, count: '9007199254740992' }],
    [{ companyId, count: '1' }, { companyId, count: '1' }],
  ]) {
    await assert.rejects(countOutstandingQuotes(db(rows), companyId));
  }
  const store = db([{ companyId, count: '0' }]);
  await assert.rejects(countOutstandingQuotes(store, 'not-a-uuid'), TypeError);
  assert.equal(store.calls.length, 0);
});

test('bound action returns company-scoped output only through the authorized read', async () => {
  const store = db([{ companyId, count: '2' }]);
  const seen = [];
  const port = createBusinessActionPort({ async withAuthorizedRead(req, read) { seen.push(req); return read(store); },
    async withAuthorizedWrite() { throw Error('writes must not be used for quotes'); } });
  assert.deepEqual(await port.perform(request()), { ok: true, output: { count: 2 } });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].companyId, companyId);
  assert.deepEqual(store.calls[0].values, [companyId]);
});

test('bound action refuses missing company, approval, input overrides and prototype-smuggled input before any read', async () => {
  const store = db([{ companyId, count: '1' }]);
  let reads = 0;
  const port = createBusinessActionPort({ async withAuthorizedRead(_req, read) { reads += 1; return read(store); } });
  for (const patch of [
    { companyId: '' }, { companyId: null }, { companyId: 'not-a-uuid' },
    { approved: true }, { input: { companyId: other } }, { input: { status: 'sent' } },
    { input: Object.create({ companyId: other }) }, { input: null },
  ]) {
    const refused = await port.perform(request(patch));
    assert.equal(refused.ok, false);
    assert.equal(refused.retryable, false);
  }
  assert.equal(reads, 0);
  assert.equal(store.calls.length, 0);
});

test('unbound or cross-company actions are refused and a cross-company row is never returned', async () => {
  const store = db([{ companyId: other, count: '5' }]);
  const port = createBusinessActionPort({ async withAuthorizedRead(_req, read) { return read(store); } });
  await assert.rejects(port.perform(request()), /tenant scope mismatch/);
  for (const action of ['quotes.create', 'quotes.send', 'messages.send', 'constructor']) {
    assert.deepEqual(await port.perform(request({ action })), { ok: false, error: 'action_unbound', retryable: false });
  }
});

test('authorization denial and database failure are not converted into zero quotes', async () => {
  const denied = createBusinessActionPort({ async withAuthorizedRead() { throw Error('denied'); } });
  await assert.rejects(denied.perform(request()), /denied/);
  const failed = createBusinessActionPort({ async withAuthorizedRead(_req, read) {
    return read({ async query() { throw Error('database unavailable'); } });
  } });
  await assert.rejects(failed.perform(request()), /database unavailable/);
});
