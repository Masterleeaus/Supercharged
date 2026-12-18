// Issue 710. Owner decision, 16 December 2026: AI for paid-plan businesses only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPaidPlanEntitlement, PAID_PLAN_SQL } from '../../server/workforce/runtime/paid-plan-entitlement.ts';

const CO = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-16T05:00:00Z');

function fakeDb(rows) {
  const calls = [];
  return {
    calls,
    async query(text, values) {
      calls.push({ text, values });
      if (rows instanceof Error) throw rows;
      return { rows };
    },
  };
}

test('a business with a paid plan may use AI; the company and the time are passed as values', async () => {
  const db = fakeDb([{ paid: true }]);
  const entitlement = createPaidPlanEntitlement({ db, now: () => NOW });
  assert.equal(await entitlement.hasPaidPlan(CO), true);
  assert.equal(db.calls.length, 1);
  assert.equal(db.calls[0].text, PAID_PLAN_SQL);
  assert.deepEqual(db.calls[0].values, [CO, NOW]);
});

test('no paid plan, an odd answer or a database error means no AI', async () => {
  for (const rows of [[{ paid: false }], [], [{ paid: 'true' }], [{ paid: 1 }], [{ paid: true }, { paid: true }], new Error('down')]) {
    const entitlement = createPaidPlanEntitlement({ db: fakeDb(rows), now: () => NOW });
    assert.equal(await entitlement.hasPaidPlan(CO), false);
  }
});

test('a malformed company id or clock never reaches the database', async () => {
  const db = fakeDb([{ paid: true }]);
  const entitlement = createPaidPlanEntitlement({ db, now: () => NOW });
  for (const id of ['', 'co-1', `${CO} OR 1=1`, null, undefined, 42]) assert.equal(await entitlement.hasPaidPlan(id), false);
  assert.equal(db.calls.length, 0);
  const badClock = createPaidPlanEntitlement({ db, now: () => new Date('nope') });
  assert.equal(await badClock.hasPaidPlan(CO), false);
  assert.equal(db.calls.length, 0);
});

test('the check reads through the business owner and requires an active, unexpired, priced, non-free plan', () => {
  for (const part of [
    "m.role = 'owner'",
    'u.is_active = true',
    'u.is_deleted = false',
    "s.status = 'active'",
    's.current_period_end > $2',
    'p.is_active = true',
    "lower(p.name) <> 'free'",
    '(p.monthly_price > 0 OR COALESCE(p.yearly_price, 0) > 0)',
    'm.company_id = $1::uuid',
    's.company_id = m.company_id',
  ]) assert.ok(PAID_PLAN_SQL.includes(part), part);
});
