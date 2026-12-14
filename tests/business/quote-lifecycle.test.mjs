import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertQuoteEditable, planQuoteTransition, planApprovedQuoteJob, validateQuoteTotals } from '../../server/modules/business/quote-lifecycle.mjs';
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
const id = '00000000-0000-4000-8000-000000000003';
const clientId = '00000000-0000-4000-8000-000000000004';
const jobId = '00000000-0000-4000-8000-000000000005';
const now = new Date('2026-12-14T07:00:00Z');
const future = new Date('2026-12-15T07:00:00Z');
const quote = (status = 'draft', more = {}) => ({ id, companyId: A, clientId, status,
  subtotalCents: 10000, taxCents: 1000, totalCents: 11000, expiresAt: future, ...more });
test('draft may be edited and sent, with server timestamp', () => {
  assert.doesNotThrow(() => assertQuoteEditable(A, quote()));
  assert.deepEqual(planQuoteTransition(A, quote(), 'sent', now), { status: 'sent', sentAt: now });
});
test('sent and finalized quotes are immutable', () => {
  for (const s of ['sent', 'approved', 'declined', 'expired']) assert.throws(() => assertQuoteEditable(A, quote(s)), /immutable/);
});
test('only canonical status transitions are accepted', () => {
  for (const next of ['approved', 'declined']) assert.deepEqual(planQuoteTransition(A, quote('sent'), next, now), { status: next });
  for (const s of ['approved', 'declined', 'expired']) assert.throws(() => planQuoteTransition(A, quote(s), 'sent', now), /transition/);
  assert.throws(() => planQuoteTransition(A, quote(), 'approved', now), /transition/);
  assert.throws(() => planQuoteTransition(A, quote('sent'), 'draft', now), /transition/);
  assert.throws(() => planQuoteTransition(A, quote(), 'unknown', now), /status/);
});
test('expiry boundary prevents approval or sending; only due quotes expire', () => {
  assert.throws(() => planQuoteTransition(A, quote(), 'sent', future), /expired/);
  assert.throws(() => planQuoteTransition(A, quote('sent'), 'approved', future), /expired/);
  assert.throws(() => planQuoteTransition(A, quote('sent'), 'declined', future), /expired/);
  assert.throws(() => planQuoteTransition(A, quote('sent'), 'expired', now), /transition/);
  assert.deepEqual(planQuoteTransition(A, quote('sent'), 'expired', future), { status: 'expired' });
  assert.throws(() => planQuoteTransition(A, quote('sent', { expiresAt: null }), 'expired', future), /transition/);
});
test('same-status requests do not repeat side effects', () => {
  assert.equal(planQuoteTransition(A, quote('sent'), 'sent', now), null);
  assert.equal(planQuoteTransition(A, quote('approved'), 'approved', future), null);
});
test('totals must be consistent integer minor units and within storage bounds', () => {
  assert.doesNotThrow(() => validateQuoteTotals(quote()));
  for (const totalCents of [-1, 11001, 1.1, NaN, 2147483648, '11000']) {
    assert.throws(() => planQuoteTransition(A, quote('draft', { totalCents }), 'sent', now), /totals/);
  }
});
test('cross-company records and malformed input are rejected', () => {
  assert.throws(() => planQuoteTransition(B, quote(), 'sent', now), /unavailable/);
  assert.throws(() => assertQuoteEditable(B, quote()), /unavailable/);
  assert.throws(() => planApprovedQuoteJob(B, quote('approved')), /unavailable/);
  assert.throws(() => planQuoteTransition(A, quote(), 'sent', new Date(NaN)), /timestamp/);
});
test('approved quote plans one canonical draft work order; existing link is returned', () => {
  assert.deepEqual(planApprovedQuoteJob(A, quote('approved')), { action: 'create', companyId: A, clientId, propertyId: null, totalCents: 11000, status: 'draft' });
  assert.deepEqual(planApprovedQuoteJob(A, quote('approved', { workOrderId: jobId })), { action: 'existing', workOrderId: jobId });
  for (const s of ['draft', 'sent', 'declined', 'expired']) assert.throws(() => planApprovedQuoteJob(A, quote(s)), /approved/);
  assert.throws(() => planApprovedQuoteJob(A, quote('approved', { clientId: 'bad' })), /link/);
});
