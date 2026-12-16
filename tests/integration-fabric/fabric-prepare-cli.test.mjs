import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const cli = fileURLToPath(new URL('../../scripts/fabric-prepare.mjs', import.meta.url));
const fixture = () => ({
  passport: { schemaVersion: 1, capabilityId: 'finance.margin', source: { locator: 'fixture.zip', version: '1', sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' }, license: { identifier: 'MIT', evidence: 'fixture LICENSE' }, dependencies: [], permissions: ['finance.read'], pathway: 'native' },
  capabilityRequirements: [{ id: 'finance.cost', version: '1' }],
  canonicalSnapshot: [{ id: 'finance.cost', version: '1', owner: 'finance', state: 'verified', dependencies: [] }]
});
function execute(...args) {
  const result = spawnSync(process.execPath, ['--experimental-transform-types', cli, ...args], { encoding: 'utf8', timeout: 10000 });
  assert.equal(result.error, undefined);
  return { code: result.status, body: JSON.parse(result.stdout) };
}
function files(t) {
  const dir = mkdtempSync(join(tmpdir(), 'fabric-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const json = join(dir, 'candidate.json'), source = join(dir, 'source.zip');
  writeFileSync(json, JSON.stringify(fixture())); writeFileSync(source, 'abc');
  return { json, source, dir };
}
test('CLI invokes real merged Factory and returns a non-authorizing candidate', t => {
  const { json, source } = files(t);
  const { code, body } = execute('prepare', json, source);
  assert.equal(code, 0); assert.equal(body.status, 'candidate'); assert.deepEqual(body.dependencyOrder, ['finance.cost']);
  assert.equal(body.activationAllowed, false); assert.equal(body.evidenceAuthority, 'caller-supplied');
});
test('CLI blocks tampered bytes and redacts caller version strings', t => {
  const { json, source } = files(t);
  writeFileSync(source, 'bad');
  assert.deepEqual(execute('prepare', json, source).body.errors, ['source.digestMismatch']);
  writeFileSync(source, 'abc'); const input = fixture(); input.capabilityRequirements[0].version = 'secret-version'; writeFileSync(json, JSON.stringify(input));
  const result = execute('prepare', json, source);
  assert.equal(result.code, 1); assert.deepEqual(result.body.errors, ['version']); assert.equal(JSON.stringify(result).includes('secret-version'), false);
});
test('CLI invokes real registry projection and reports dependency impact', t => {
  const { json } = files(t);
  const row = (id, dependencies) => ({ id, version: '1', assigned_agent: 'owner', lifecycle_state: 'IMPLEMENTED', aliases: [], dependencies });
  writeFileSync(json, JSON.stringify({ schema_version: 1, capabilities: [row('a', []), row('b', [{ id: 'a', version: '1' }])] }));
  const result = execute('registry', json, 'a');
  assert.equal(result.code, 0); assert.deepEqual(result.body.impacted, ['b']); assert.equal(result.body.impactComplete, true); assert.equal(result.body.activationAllowed, false);
  writeFileSync(json, JSON.stringify({ schema_version: 1, capabilities: [{ id: 'a', aliases: [] }] }));
  const blocked = execute('registry', json, 'a'); assert.equal(blocked.code, 1); assert.equal(blocked.body.impactComplete, false);
});
test('CLI rejects malformed, oversized, non-file and extra-field inputs', t => {
  const { json, source, dir } = files(t);
  writeFileSync(json, '{bad'); assert.equal(execute('prepare', json, source).code, 2);
  writeFileSync(json, JSON.stringify({ ...fixture(), sourceBytes: [] })); assert.equal(execute('prepare', json, source).code, 2);
  writeFileSync(json, JSON.stringify(fixture())); truncateSync(source, 32 * 1024 * 1024 + 1); assert.equal(execute('prepare', json, source).code, 2);
  assert.equal(execute('prepare', json, dir).code, 2); assert.equal(execute('unknown', json, source).code, 2);
});
