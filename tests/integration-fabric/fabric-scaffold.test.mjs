import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const cli = fileURLToPath(new URL('../../scripts/fabric-scaffold.mjs', import.meta.url));
const root = fileURLToPath(new URL('../../', import.meta.url));
function setup(t, names) {
  const dir = mkdtempSync(join(tmpdir(), 'fabric-scaffold-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const archive = join(dir, 'source.zip'), out = join(dir, 'draft');
  const created = spawnSync('python3', ['-c', 'import sys,zipfile\nwith zipfile.ZipFile(sys.argv[1], "w") as z:\n for name in sys.argv[2:]: z.writestr(name, "fixture")', archive, ...names]);
  assert.equal(created.status, 0);
  return { archive, out };
}
function run(archive, out, id = 'finance.margin') {
  const result = spawnSync(process.execPath, ['--experimental-transform-types', cli, archive, id, out], { encoding: 'utf8', timeout: 15000, cwd: root });
  assert.equal(result.error, undefined);
  return result;
}
function read(out, name) { return JSON.parse(readFileSync(join(out, name), 'utf8')); }
test('real ZIP scanner and language module generate deterministic source-bound drafts', t => {
  const { archive, out } = setup(t, ['extension.json', 'src/Engine.php', 'tests/EngineTest.php']);
  const result = run(archive, out);
  assert.equal(result.status, 0, result.stderr);
  const plan = read(out, 'package-plan.json');
  assert.equal(plan.archiveSha256, createHash('sha256').update(readFileSync(archive)).digest('hex'));
  assert.equal(plan.adapters[0].language, 'php');
  assert.deepEqual(plan.adapters[0].sources, [{ path: 'src/Engine.php', sha256: createHash('sha256').update('fixture').digest('hex') }]);
  assert.equal(plan.adapters[0].originalTests[0].path, 'tests/EngineTest.php');
  assert.equal(plan.activationAllowed, false);
  const inventoryReport = read(out, 'inventory-report.json');
  assert.equal(inventoryReport.archiveSha256, plan.archiveSha256);
  assert.equal(inventoryReport.activationAllowed, false);
  assert.deepEqual(read(out, 'inventory.json'), inventoryReport.inventory);
  assert.equal(inventoryReport.inventory.files.length, 3);
  const hostMap = read(out, 'host-dependency-map.json');
  assert.equal(hostMap.status, 'manifest-review-required');
  assert.equal(hostMap.dependencyClosureVerified, false);
  assert.equal(hostMap.activationAllowed, false);
  assert.equal(hostMap.registrySha256, createHash('sha256').update(readFileSync(join(root, 'docs/donors/CAPABILITY_REGISTRY.json'))).digest('hex'));
  const language = read(out, 'language-report.json');
  assert.equal(language.activationAllowed, false);
  assert.deepEqual(language.candidates[0].sources, plan.adapters[0].sources.map(item => item.path));
  assert.deepEqual(language.candidates[0].tests, plan.adapters[0].originalTests.map(item => item.path));
  assert.equal(read(out, 'parity.draft.json').candidateDigest, null);
  assert.match(readFileSync(join(out, 'adapter-php.draft.ts'), 'utf8'), /fabric.adapter-not-connected/);
  assert.equal(run(archive, out).status, 1);
  assert.deepEqual(read(out, 'package-plan.json'), plan);
});
test('mixed packages keep distinct adapter drafts and source evidence', t => {
  const { archive, out } = setup(t, ['package.json', 'src/main.ts', 'Cargo.toml', 'src/lib.rs']);
  assert.equal(run(archive, out).status, 0);
  const plan = read(out, 'package-plan.json');
  assert.deepEqual(plan.adapters.map(adapter => adapter.language), ['typescript', 'rust']);
  assert.ok(existsSync(join(out, 'adapter-typescript.draft.ts')));
  assert.ok(existsSync(join(out, 'adapter-rust.draft.ts')));
});
test('unsafe, unsupported or invalid input never creates scaffold directory', t => {
  for (const names of [['../bad.php'], ['README.md']]) {
    const { archive, out } = setup(t, names);
    assert.equal(run(archive, out).status, 1); assert.equal(existsSync(out), false);
  }
  const { archive, out } = setup(t, ['package.json', 'src/a.ts']);
  assert.equal(run(archive, out, '../bad').status, 1); assert.equal(existsSync(out), false);
});
test('generated parity test fails until observations are supplied; real comparator catches mismatch', t => {
  const { archive, out } = setup(t, ['package.json', 'src/main.ts']);
  assert.equal(run(archive, out).status, 0);
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const check = () => spawnSync(process.execPath, ['--test', '--experimental-transform-types', join(out, 'adapter.draft.test.mjs')], { cwd: root, env, encoding: 'utf8', timeout: 15000 });
  const first = check(); assert.equal(first.status, 1); assert.match(first.stdout, /supply original and adapted observations/);
  const draft = read(out, 'parity.draft.json');
  draft.candidateDigest = 'b'.repeat(64); draft.fixtures = [{ id: 'control', inputDigest: 'c'.repeat(64), expected: 42, reference: 42, candidate: 42 }];
  writeFileSync(join(out, 'parity.draft.json'), JSON.stringify(draft));
  const second = check(); assert.equal(second.status, 0, second.stdout + second.stderr);
  draft.fixtures[0].candidate = 41; writeFileSync(join(out, 'parity.draft.json'), JSON.stringify(draft));
  assert.equal(check().status, 1);
});
