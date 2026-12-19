// Issue #707: reading Stripe's billing period and an invoice's subscription in the API version the app pins
// (2025-10-29.clover) and in older shapes, and binding a subscription only to a business its buyer owns.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ownsCompany, resolveSubscriptionCompany, stripeInvoicePaymentIntentId, stripeInvoiceSubscriptionId, stripeSubscriptionPeriod,
} from '../../server/engines/payment/subscription-company.ts';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';

test('the billing period comes from subscription items in the current API', () => {
  const p = stripeSubscriptionPeriod({ items: { data: [{ current_period_start: 1000, current_period_end: 2000 }] } });
  assert.deepEqual(p, { start: new Date(1000_000), end: new Date(2000_000) });
});

test('older API versions with the period on the subscription still work', () => {
  assert.deepEqual(stripeSubscriptionPeriod({ current_period_start: 10, current_period_end: 20 }), { start: new Date(10_000), end: new Date(20_000) });
});

test('several items give the widest period', () => {
  const p = stripeSubscriptionPeriod({ items: { data: [
    { current_period_start: 100, current_period_end: 300 }, { current_period_start: 50, current_period_end: 400 },
  ] } });
  assert.deepEqual(p, { start: new Date(50_000), end: new Date(400_000) });
});

test('no period, a backwards period or junk gives none rather than a guess', () => {
  for (const sub of [null, {}, { items: { data: [] } }, { current_period_start: 20, current_period_end: 10 },
    { items: { data: [{ current_period_start: 'x', current_period_end: 5 }] } }, { current_period_start: 0, current_period_end: 0 }]) {
    assert.equal(stripeSubscriptionPeriod(sub), null, JSON.stringify(sub));
  }
});

test('an invoice names its subscription under parent in the current API, or directly in older ones', () => {
  assert.equal(stripeInvoiceSubscriptionId({ parent: { subscription_details: { subscription: 'sub_1' } } }), 'sub_1');
  assert.equal(stripeInvoiceSubscriptionId({ parent: { subscription_details: { subscription: { id: 'sub_2' } } } }), 'sub_2');
  assert.equal(stripeInvoiceSubscriptionId({ subscription: 'sub_3' }), 'sub_3');
  assert.equal(stripeInvoiceSubscriptionId({ parent: null }), null);
  assert.equal(stripeInvoiceSubscriptionId(undefined), null);
});

test('an invoice payment intent is read from the current payments collection or older field', () => {
  assert.equal(stripeInvoicePaymentIntentId({ payments: { data: [{ payment: { payment_intent: 'pi_current' } }] } }), 'pi_current');
  assert.equal(stripeInvoicePaymentIntentId({ payment_intent: { id: 'pi_legacy' } }), 'pi_legacy');
  assert.equal(stripeInvoicePaymentIntentId({ payment_intent: 'pi_legacy_string' }), 'pi_legacy_string');
  assert.equal(stripeInvoicePaymentIntentId({ payments: { data: [{ payment: { type: 'payment_record' } }] } }), null);
  assert.equal(stripeInvoicePaymentIntentId(null), null);
});

function fakeDb(rows, { fail = false } = {}) {
  return { calls: [], async query(text, values) { this.calls.push({ text, values }); if (fail) throw new Error('down'); return { rows }; } };
}

test('a subscription binds only to a business the buyer owns', async () => {
  const db = fakeDb([{ company_id: A }]);
  assert.equal(await ownsCompany(db, 'u1', A), true);
  assert.equal(await ownsCompany(db, 'u1', B), false);
  assert.equal(await ownsCompany(db, 'u1', 'not-a-uuid'), false);
  assert.equal(await resolveSubscriptionCompany(db, 'u1', A), A);
  assert.equal(await resolveSubscriptionCompany(db, 'u1', B), null);
  assert.match(db.calls[0].text, /role = 'owner'/);
  assert.match(db.calls[0].text, /is_active = true AND u\.is_deleted = false/);
});

test('without a chosen business, only an owner of exactly one business gets it', async () => {
  assert.equal(await resolveSubscriptionCompany(fakeDb([{ company_id: A }]), 'u1'), A);
  assert.equal(await resolveSubscriptionCompany(fakeDb([]), 'u1'), null);
  assert.equal(await resolveSubscriptionCompany(fakeDb([{ company_id: A }, { company_id: B }]), 'u1'), null);
});

test('a database error binds nothing', async () => {
  assert.equal(await resolveSubscriptionCompany(fakeDb([], { fail: true }), 'u1'), null);
  assert.equal(await ownsCompany(fakeDb([], { fail: true }), 'u1', A), false);
});
