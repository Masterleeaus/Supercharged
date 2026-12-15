import test from 'node:test';
import assert from 'node:assert/strict';
import { describeScalarRead, projectReadCatalogue } from '../../server/intelligence/read-catalogue.ts';
const read = { id: 'booking.read', risk: 'low', access: 'read', schema: { z: { type: 'string', required: true }, limit: { type: 'number' }, a: { type: 'boolean', required: true } }, handler() { throw Error('must not invoke'); } };
test('read description derives sorted required scalar slots without running handler', () => {
  const actual = describeScalarRead(read);
  assert.deepEqual(actual, { name: 'booking.read', requiredSlots: ['a', 'z'] });
  assert.ok(Object.isFrozen(actual) && Object.isFrozen(actual.requiredSlots));
});
test('write, implicit access, risky, external category and non-scalar schemas are unavailable', () => {
  for (const patch of [{ access: 'write' }, { access: undefined }, { risk: 'high' }, { category: 'money' }, { category: 'customer_send' }, { schema: { x: { type: 'array' } } }, { schema: { companyId: { type: 'string' } } }, { handler: null }]) assert.equal(describeScalarRead({ ...read, ...patch }), null);
});
test('registry-only presence never enables unverified or unauthorized bindings', () => {
  const registry = { describeRead: name => name === read.id ? describeScalarRead(read) : null };
  assert.deepEqual(projectReadCatalogue(registry, []), []);
  const binding = { name: read.id, aliases: ['find booking'] };
  const actual = projectReadCatalogue(registry, [binding, { name: 'missing.read', aliases: [] }]);
  assert.deepEqual(actual, [{ name: read.id, aliases: ['find booking'], requiredSlots: ['a', 'z'] }]);
  binding.aliases.push('different');
  assert.deepEqual(actual[0].aliases, ['find booking']);
  assert.deepEqual(projectReadCatalogue({}, [binding]), []);
});
test('invalid and duplicate binding definitions fail closed', () => {
  const registry = { describeRead: () => describeScalarRead(read) };
  const binding = { name: read.id, aliases: ['find booking'] };
  for (const bad of [[binding, binding], [{ name: read.id, aliases: ['hidden\u200b'] }], [{ name: 'constructor', aliases: [] }], [{ name: read.id, aliases: new Array(1) }]]) assert.deepEqual(projectReadCatalogue(registry, bad), []);
});
