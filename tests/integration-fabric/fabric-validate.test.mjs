import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const cli = fileURLToPath(new URL('../../scripts/fabric-validate.mjs', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'fabric-validate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const reference = join(dir, 'ref.bin'), candidate = join(dir, 'candidate.bin'), evidence = join(dir, 'evidence.json');
  writeFileSync(reference, 'reference'); writeFileSync(candidate, 'candidate');
  const suite = { schemaVersion: 1, referenceDigest: sha('reference'), candidateDigest: sha('candidate'), fixtures: [{ id: 'sample', inputDigest: sha('input'), expected: 42, reference: 42, candidate: 42 }] };
  const save = () => writeFileSync(evidence, JSON.stringify(suite));
  save();
  const run = (...args) => {
    const result = spawnSync(process.execPath, ['--experimental-transform-types', cli, ...args], { encoding: 'utf8', timeout: 10000 });
    assert.equal(result.error, undefined);
    return { code: result.status, report: JSON.parse(result.stdout) };
  };
  return { reference, candidate, evidence, suite, save, run: () => run(reference, candidate, evidence), rawRun: run };
}
test('matching observations bind both actual artifacts without implying certification', t => {
  const x = setup(t), result = x.run();
  assert.equal(result.code, 0); assert.equal(result.report.status, 'evidence-match');
  assert.equal(result.report.artifactBinding, true); assert.equal(result.report.fixtureCount, 1);
  assert.equal(result.report.activationAllowed, false); assert.ok(result.report.pendingEvidence.includes('verified-observation-provenance'));
});
test('changed reference or candidate bytes block previously matching observations', t => {
  const x = setup(t); writeFileSync(x.reference, 'tampered');
  assert.deepEqual(x.run().report.errors, ['evidence.artifactMismatch']);
  writeFileSync(x.reference, 'reference'); writeFileSync(x.candidate, 'tampered');
  assert.equal(x.run().code, 1); assert.equal(x.run().report.artifactBinding, false);
});
test('same wrong result is blocked and raw observations are not exposed', t => {
  const x = setup(t); x.suite.fixtures[0].reference = 'private-value'; x.suite.fixtures[0].candidate = 'private-value'; x.save();
  const result = x.run(); assert.equal(result.code, 1); assert.equal(result.report.failedCount, 1);
  assert.equal(result.report.artifactBinding, true); assert.equal(JSON.stringify(result).includes('private-value'), false);
});
test('empty evidence, oversized artifact, malformed JSON and missing arguments fail closed', t => {
  const x = setup(t); x.suite.fixtures = []; x.save(); assert.equal(x.run().code, 2);
  writeFileSync(x.evidence, '{bad'); assert.equal(x.run().code, 2);
  x.save(); truncateSync(x.candidate, 32 * 1024 * 1024 + 1); assert.equal(x.run().code, 2);
  assert.equal(x.rawRun(x.reference).code, 2);
});
