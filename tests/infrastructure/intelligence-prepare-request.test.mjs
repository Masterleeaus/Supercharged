import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLocalRequest } from '../../server/intelligence/prepare-request.ts';
const context = { companyId: 'c1', actorId: 'a1', purpose: 'assistant', nowMs: 100 };
const definitions = [{ name: 'booking.read', aliases: ['find booking'], requiredSlots: ['id'] }];
const fact = (overrides = {}) => ({ companyId: 'c1', actorId: 'a1', field: 'id', evidenceId: 'e1', revision: 'r1', source: 'canonical', value: 'booking-1', verified: true, observedAt: 90, expiresAt: 110, ...overrides });
const prepare = (facts, text = 'find booking', defs = definitions) => prepareLocalRequest(context, text, defs, facts);
test('exact intent composes with verified fact precedence and provenance', () => {
  const result = prepare([fact(), fact({ evidenceId: 'e2', source: 'explicit', value: 'booking-2' })]);
  assert.equal(result.kind, 'prepared');
  assert.equal(result.intent.name, 'booking.read');
  assert.equal(result.intent.slots.id, 'booking-2');
  assert.equal(result.provenance.id.evidenceId, 'e2');
  assert.equal(result.provenance.id.expiresAt, 110);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.intent.slots) && Object.isFrozen(result.provenance));
});
test('missing, stale, suggested or conflicting slots require clarification', () => {
  for (const facts of [[], [fact({ expiresAt: 100 })], [fact({ source: 'default' })], [fact({ source: 'computation' })], [fact(), fact({ evidenceId: 'e2', value: 'other' })]]) {
    assert.deepEqual(prepare(facts), { kind: 'clarify', missing: ['id'] });
  }
});
test('foreign scope, unexpected fields, duplicate evidence and malformed facts fail closed', () => {
  for (const facts of [[fact({ companyId: 'c2' })], [fact({ actorId: 'a2' })], [fact({ field: 'other' })], [fact(), fact()], [fact({ value: Infinity })]]) assert.equal(prepare(facts).kind, 'invalid');
  assert.equal(prepare([], 'find booking', [{ ...definitions[0], requiredSlots: ['companyId'] }]).kind, 'invalid');
  assert.equal(prepare([], 'find booking', [{ ...definitions[0], requiredSlots: ['id', 'id'] }]).kind, 'invalid');
});
test('unsupported or ambiguous requests do not invent an intent', () => {
  assert.equal(prepare([], 'find booking then cancel it').kind, 'unsupported');
  assert.equal(prepare([], 'find booking', []).kind, 'unsupported');
  assert.equal(prepare([], 'find booking', [...definitions, { name: 'other.read', aliases: ['find booking'], requiredSlots: [] }]).kind, 'ambiguous');
  assert.equal(prepare([], 'find\u200b booking').kind, 'invalid');
});
test('zero-required-slot requests need no evidence or provider', () => {
  const result = prepare([], 'help', [{ name: 'help.read', aliases: ['help'], requiredSlots: [] }]);
  assert.equal(result.kind, 'prepared');
  assert.deepEqual(Object.keys(result.intent.slots), []);
  assert.deepEqual(Object.keys(result.provenance), []);
});
