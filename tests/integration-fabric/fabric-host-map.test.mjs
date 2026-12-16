import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapHostDependencies } from '../../scripts/fabric-host-map.mjs';
const registry = { schema_version: 1, capabilities: [{ id: 'business.crm', name: 'Customer data', aliases: ['crm'], issue: 5 }], integration_packages: [{ id: 'integration.signal', name: 'Titan Signal / operational feed', owning_issue: 921 }] };
const inventory = (overrides = {}) => ({ archiveSha256: 'a'.repeat(64), activationAllowed: false, inventory: { files: [{path: 'extension.json', sha256: 'b'.repeat(64)}] }, hostDeclarations: {status: 'declared-unverified', dependencyClosureVerified: false, manifestSha256: 'b'.repeat(64), dependencies: [{slug: 'crm', version: '>=1.3.0-alpha.24'}], requiredEngines: ['crm', 'command-bus'], optionalEngines: ['titan-signal'], requires: {php: '>=8.2'}, ...overrides} });
test('exact candidate mapping preserves required constraints and separates host requirements', () => {
  const r = mapHostDependencies(inventory(), registry);
  assert.equal(r.status, 'review-required');
  assert.equal(r.required.length, 2);
  assert.equal(r.required[0].status, 'unmapped');
  assert.equal(r.required[1].versionConstraint, '>=1.3.0-alpha.24');
  assert.deepEqual(r.required[1].candidates, [{id:'business.crm', kind:'capability', issue:5}]);
  assert.equal(r.optional[0].candidates[0].id, 'integration.signal');
  assert.equal(r.hostRequirements[0].status, 'host-review-required');
  assert.equal(r.dependencyClosureVerified, false);
  assert.equal(r.activationAllowed, false);
  assert.equal(r.required[1].compatibilityVerified, false);
});
test('ambiguous aliases never choose a winner or fuzzy match partial names', () => {
  const r = mapHostDependencies(inventory({optionalEngines:['signal','titan-signal']}), {...registry, capabilities:[...registry.capabilities,{id:'other.crm', aliases:['CRM'], issue:8}]});
  assert.equal(r.required[1].status, 'ambiguous');
  assert.equal(r.required[1].candidates.length, 2);
  assert.equal(r.optional[0].status, 'unmapped');
  assert.equal(r.optional[1].status, 'candidate-review-required');
});
test('missing declarations remain unknown rather than verified empty dependencies', () => {
  const r = mapHostDependencies(inventory({dependencies:null, requiredEngines:null, optionalEngines:null, requires:null}), registry);
  assert.deepEqual(r.missingDeclarations, ['dependencies','requiredEngines','optionalEngines','requires']);
  assert.equal(r.dependencyClosureVerified, false);
  assert.equal(mapHostDependencies(inventory({status:'not-observed'}), registry).status, 'manifest-review-required');
});
test('reject invalid manifest binding, duplicate identity and overlapping required/optional declarations', () => {
  assert.equal(mapHostDependencies(inventory({manifestSha256:'c'.repeat(64)}),registry).status,'invalid-inventory');
  assert.equal(mapHostDependencies(inventory({optionalEngines:['CRM']}),registry).status,'invalid-inventory');
  assert.equal(mapHostDependencies(inventory(),{...registry,capabilities:[...registry.capabilities,...registry.capabilities]}).status,'invalid-registry');
});
