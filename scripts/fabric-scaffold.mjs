import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareLanguages } from '../server/integration-fabric/language-preparation.ts';
import { mapHostDependencies } from './fabric-host-map.mjs';

// Local developer drafts only. The existing importer owns archive inspection.
const scanner = fileURLToPath(new URL('./fabric-inventory.py', import.meta.url));
const idPattern = /^[a-z][a-z0-9_.-]{0,127}$/;
const digestPattern = /^[a-f0-9]{64}$/;
function generate(archive, capabilityId, output) {
  if (!idPattern.test(capabilityId)) throw Error('scaffold.capability');
  const scanned = spawnSync('python3', [scanner, resolve(archive)], { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
  if (scanned.error || scanned.status !== 0) throw Error('scaffold.inventory');
  const report = JSON.parse(scanned.stdout);
  if (!digestPattern.test(report.archiveSha256) || report.activationAllowed !== false) throw Error('scaffold.inventory');
  const language = prepareLanguages(report.inventory);
  if (language.status !== 'candidate') throw Error('scaffold.language');
  const hashes = new Map(report.inventory.files.map(file => [file.path, file.sha256]));
  const evidence = paths => paths.map(path => ({ path, sha256: hashes.get(path) }));
  const adapters = language.candidates.map(candidate => ({
    language: candidate.language, framework: candidate.framework,
    manifests: evidence(candidate.manifests), locks: evidence(candidate.locks),
    sources: evidence(candidate.sources), originalTests: evidence(candidate.tests),
    review: candidate.review, draft: 'adapter-' + candidate.language + '.draft.ts',
  }));
  const plan = { schemaVersion: 1, capabilityId, archiveSha256: report.archiveSha256,
    status: 'prepared-draft', activationAllowed: false, adapters,
    pendingEvidence: ['license-and-dependencies', 'reviewed-contract-and-canonical-caller', 'original-test-execution', 'candidate-artifact-binding', 'mounted-workflow-and-owner-review'] };
  // Use the checked-in canonical registry; a match is a review candidate, not compatibility.
  const registryPath = new URL('../docs/donors/CAPABILITY_REGISTRY.json', import.meta.url);
  const registryStat = statSync(registryPath);
  if (!registryStat.isFile() || registryStat.size > 4 * 1024 * 1024) throw Error('scaffold.registry');
  const registryBytes = readFileSync(registryPath);
  if (registryBytes.length !== registryStat.size) throw Error('scaffold.registry');
  const hostMap = mapHostDependencies(report, JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(registryBytes)));
  const files = new Map();
  files.set('host-dependency-map.json', JSON.stringify({ ...hostMap, registrySha256: createHash('sha256').update(registryBytes).digest('hex') }, null, 2) + '\n');
  // Preserve the existing scan and classification; do not rescan or trust cached caller data.
  files.set('inventory-report.json', JSON.stringify(report, null, 2) + '\n');
  files.set('inventory.json', JSON.stringify(report.inventory, null, 2) + '\n');
  files.set('language-report.json', JSON.stringify(language, null, 2) + '\n');
  files.set('package-plan.json', JSON.stringify(plan, null, 2) + '\n');
  for (const adapter of adapters) {
    const identity = JSON.stringify({ capabilityId, archiveSha256: report.archiveSha256, language: adapter.language, framework: adapter.framework });
    files.set(adapter.draft, '// REVIEW DRAFT: not a registered adapter. Bind the reviewed contract and existing canonical caller before use.\n' +
      'export const draftIdentity = ' + identity + ' as const;\n' +
      'export type ReviewedInput = never;\nexport type ReviewedOutput = never;\n' +
      'export async function invokeReviewedAdapter(_input: ReviewedInput): Promise<ReviewedOutput> {\n  throw new Error("fabric.adapter-not-connected");\n}\n');
  }
  files.set('parity.draft.json', JSON.stringify({ schemaVersion: 1, referenceDigest: report.archiveSha256, candidateDigest: null, fixtures: [] }, null, 2) + '\n');
  const imports = adapters.map((adapter, index) => 'import { invokeReviewedAdapter as draft' + index + ' } from ' + JSON.stringify('./' + adapter.draft) + ';').join('\n');
  const refusalTests = adapters.map((adapter, index) => 'test(' + JSON.stringify(adapter.language + ' draft refuses invocation') + ', async () => { await assert.rejects(draft' + index + '(undefined), /fabric\\.adapter-not-connected/); });').join('\n');
  files.set('adapter.draft.test.mjs', `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
${imports}
${refusalTests}
// Run from the Supercharged checkout. Populate only with independently observed results.
// This is a parity comparison test, not proof of actual donor execution or provenance.
test('reviewed parity observations are required', async () => {
  const path = fileURLToPath(new URL('./parity.draft.json', import.meta.url));
  assert.ok(statSync(path).size <= 2 * 1024 * 1024, 'evidence too large');
  const { compareParityEvidence } = await import(pathToFileURL(resolve('server/integration-fabric/integration-laboratory.ts')).href);
  const report = compareParityEvidence(JSON.parse(readFileSync(path, 'utf8')));
  assert.equal(report.status, 'match', 'supply original and adapted observations plus independently expected results');
  assert.equal(report.referenceDigest, ${JSON.stringify(report.archiveSha256)});
  assert.ok(report.cases.length > 0);
});
`);
  // Never overwrite an existing directory; generated names are fixed, not archive paths.
  const dir = resolve(output);
  mkdirSync(dir, { mode: 0o700 });
  for (const [name, content] of files) writeFileSync(join(dir, name), content, { flag: 'wx', mode: 0o600 });
  return { status: plan.status, archiveSha256: plan.archiveSha256, languages: adapters.map(adapter => adapter.language), files: [...files.keys()], activationAllowed: false };
}
try {
  const args = process.argv.slice(2);
  if (args.length !== 3) throw Error('scaffold.usage');
  process.stdout.write(JSON.stringify(generate(...args)) + '\n');
} catch (error) {
  const message = error instanceof Error && /^scaffold\.[a-z]+$/.test(error.message) ? error.message : 'scaffold.failed';
  process.stderr.write(JSON.stringify({ status: 'blocked', error: message, activationAllowed: false }) + '\n');
  process.exitCode = 1;
}
