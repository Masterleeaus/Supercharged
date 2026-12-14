import test from 'node:test';
import assert from 'node:assert/strict';
import { definitionShapeError } from '../../server/workforce/smart-tasks/definition-shape.ts';
import { validateSmartTask } from '../../server/workforce/smart-tasks/validate.ts';
import { SMART_TASK_TEMPLATES } from '../../server/workforce/smart-tasks/templates.ts';

test('data preflight permits JSON, shared values and optional omitted object fields', () => {
  const item = Object.freeze({ count: 1, enabled: true });
  assert.equal(definitionShapeError({ a: item, b: item, list: [null, 2, 'x'], optional: undefined }), undefined);
  assert.equal(definitionShapeError(Object.assign(Object.create(null), { x: 1 })), undefined);
});

test('data preflight fails closed on accessors, inherited values and special objects', () => {
  let calls = 0;
  const getter = { get value() { calls++; return 1; } };
  assert.equal(definitionShapeError({ item: getter }).path, 'item.value');
  assert.equal(calls, 0);
  for (const value of [Object.create({ x: 1 }), new Date(), new Map(), new Set(), JSON.parse('{"constructor":1}'), { [Symbol('x')]: 1 }]) {
    assert.ok(definitionShapeError(value));
  }
  assert.ok(definitionShapeError(new Proxy({}, { ownKeys() { throw new Error('bad input'); } })));
});

test('data preflight rejects sparse arrays, nonfinite scalars, cycles and oversized input', () => {
  const cyclic = {}; cyclic.self = cyclic;
  const extra = [1]; extra.extra = true;
  let deep = {}; for (let i = 0; i < 20; i++) deep = { child: deep };
  const sparse = Array(2);
  sparse[1] = 1;
  for (const value of [sparse, [undefined], extra, { x: Infinity }, { x: NaN }, cyclic, deep, 'x'.repeat(4097), Array(101).fill(1), { x: 1n }]) {
    assert.ok(definitionShapeError(value));
  }
});

test('validator preserves shipped templates and rejects reserved receipt identities', () => {
  for (const template of SMART_TASK_TEMPLATES) assert.deepEqual(validateSmartTask(template).errors, [], template.id);
  for (const id of ['escalation', 'constructor', 'prototype']) {
    const result = validateSmartTask({ ...SMART_TASK_TEMPLATES[0], steps: [{ id, kind: 'action', action: 'staff_tasks.create' }] });
    assert.ok(result.errors.some((error) => error.path === 'steps[0].id'));
  }
});

test('validator rejects ambiguous references, unsafe paths and invalid comparison operands', () => {
  const base = SMART_TASK_TEMPLATES[0];
  for (const ref of [{ fact: 'message.ref', literal: 'other' }, { literal: 1, extra: true }, { literal: Infinity }, { fact: 'message.constructor.x' }, { fact: 'message.companyId.x' }]) {
    assert.equal(validateSmartTask({ ...base, steps: [{ id: 'write', kind: 'action', action: 'staff_tasks.create', input: { x: ref } }] }).ok, false);
  }
  for (const value of [[{}], [null], [Infinity], ['ok', false, {}]]) {
    assert.equal(validateSmartTask({ ...base, conditions: [{ field: 'message.ref', op: 'in', value }] }).ok, false);
  }
  assert.equal(validateSmartTask({ ...base, conditions: [{ field: 'message.ref', op: 'in', value: ['ok', 1, false] }] }).ok, true);
});
