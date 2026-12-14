import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCondition, readPath } from '../../server/workforce/smart-tasks/conditions.ts';

const check = (scope, field, op, value) => checkCondition(scope, { field, op, value });

test('a fact getter is never called or treated as missing', () => {
  let calls = 0;
  const facts = { booking: { get status() { calls++; return 'confirmed'; } } };
  assert.equal(readPath(facts, 'booking.status'), undefined);
  assert.equal(check(facts, 'booking.status', 'eq', 'confirmed'), false);
  assert.equal(check(facts, 'booking.status', 'missing'), false);
  assert.equal(calls, 0);
});

test('invalid paths and non-plain intermediate records cannot satisfy missing', () => {
  const facts = { booking: Object.assign(new Date(), { status: 'confirmed' }), amount: 5 };
  for (const field of ['booking.status', 'booking.constructor', 'amount.value', 'absent.constructor', 'absent.a.b.c.d']) {
    assert.equal(check(facts, field, 'missing'), false, field);
    assert.equal(readPath(facts, field), undefined, field);
  }
  assert.equal(check({}, 'toString', 'missing'), false);
  assert.equal(check({ booking: Object.create({ status: 'confirmed' }) }, 'booking.status', 'missing'), false);
});

test('genuinely missing or null facts and null-prototype records retain their meaning', () => {
  const facts = { booking: Object.assign(Object.create(null), { status: 'confirmed', note: null }) };
  assert.equal(check(facts, 'booking.status', 'eq', 'confirmed'), true);
  assert.equal(check(facts, 'booking.note', 'missing'), true);
  assert.equal(check(facts, 'booking.absent', 'missing'), true);
  assert.equal(check(facts, 'absent.child', 'missing'), true);
  assert.equal(check(facts, 'booking', 'exists'), true);
});

test('comparisons refuse non-finite numbers and mismatched inequality operands', () => {
  assert.equal(check({ n: NaN }, 'n', 'ne', 1), false);
  assert.equal(check({ n: Infinity }, 'n', 'eq', Infinity), false);
  assert.equal(check({ n: Infinity }, 'n', 'exists'), false);
  assert.equal(check({ n: 1 }, 'n', 'lt', Infinity), false);
  assert.equal(check({ n: 1 }, 'n', 'ne', '1'), false);
  assert.equal(check({ n: 1 }, 'n', 'in', [1, Infinity]), false);
  assert.equal(check({ n: 1 }, 'n', 'ne', 2), true);
  assert.equal(check({ n: 1 }, 'n', 'in', [1, 2]), true);
});
