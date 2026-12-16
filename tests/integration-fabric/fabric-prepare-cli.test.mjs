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

const digest = 'a'.repeat(64);
const inventory = (...paths) => ({ schemaVersion: 1, files: paths.map(path => ({ path, sha256: digest })) });
test('CLI combines verified source bytes and dependency checks with provisional language inventory', t => {
  const { json, source } = files(t);
  const input = { ...fixture(), inventory: inventory('package.json', 'src/main.ts', 'tests/main.test.ts') };
  writeFileSync(json, JSON.stringify(input));
  const result = execute('package', json, source);
  assert.equal(result.code, 0); assert.equal(result.body.languages[0].language, 'typescript');
  assert.deepEqual(result.body.dependencyOrder, ['finance.cost']);
  assert.equal(result.body.activationAllowed, false);
  assert.ok(result.body.pendingEvidence.includes('inventory-to-source-binding'));
  writeFileSync(json, JSON.stringify({ ...input, inventory: inventory('Cargo.toml', 'src/lib.rs') }));
  assert.deepEqual(execute('package', json, source).body.errors, ['package.pathwayMismatch']);
  writeFileSync(json, JSON.stringify(input)); writeFileSync(source, 'bad');
  const tampered = execute('package', json, source);
  assert.equal(tampered.code, 1); assert.deepEqual(tampered.body.languages, []);
  assert.deepEqual(tampered.body.errors, ['source.digestMismatch']);
});
test('language and parity subcommands expose merged modules with structured exit codes', t => {
  const { json } = files(t);
  writeFileSync(json, JSON.stringify(inventory('pyproject.toml', 'main.py')));
  const language = execute('languages', json);
  assert.equal(language.code, 0); assert.equal(language.body.candidates[0].language, 'python');
  const suite = { schemaVersion: 1, referenceDigest: digest, candidateDigest: 'b'.repeat(64),
    fixtures: [{ id: 'case-1', inputDigest: digest, expected: 42, reference: 42, candidate: 42 }] };
  writeFileSync(json, JSON.stringify(suite));
  assert.equal(execute('parity', json).body.parityStatus, 'match');
  suite.fixtures[0].candidate = 41; writeFileSync(json, JSON.stringify(suite));
  const mismatch = execute('parity', json);
  assert.equal(mismatch.code, 1); assert.equal(mismatch.body.parityStatus, 'mismatch');
  suite.fixtures = []; writeFileSync(json, JSON.stringify(suite));
  assert.equal(execute('parity', json).code, 2);
});
test('bundle and substitution subcommands preserve dependency and approval boundaries', t => {
  const { json } = files(t);
  const input = fixture();
  writeFileSync(json, JSON.stringify({ roots: input.capabilityRequirements, snapshot: input.canonicalSnapshot }));
  const bundle = execute('bundle', json);
  assert.equal(bundle.code, 0); assert.deepEqual(bundle.body.order, ['finance.cost']);
  const contract = { capabilityId: 'finance.cost', scope: 'tenant-a', contractDigest: digest, permissions: ['finance.read'], effect: 'read-only' };
  writeFileSync(json, JSON.stringify({ reference: contract, candidate: contract }));
  const substitute = execute('substitute', json);
  assert.equal(substitute.code, 0); assert.equal(substitute.body.activationAllowed, false);
  assert.ok(substitute.body.diagnostics.includes('shadow-evidence-required'));
  writeFileSync(json, JSON.stringify({ reference: contract, candidate: { ...contract, scope: 'tenant-b' } }));
  assert.equal(execute('substitute', json).code, 1);
  assert.equal(execute('bundle', json, 'extra').code, 2);
});
