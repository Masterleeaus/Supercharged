import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { prepareIntegrationCandidate } from '../server/integration-fabric/integration-factory.ts';
import { analyseDevelopmentRegistry } from '../server/integration-fabric/registry-projection.ts';
import { prepareLanguages } from '../server/integration-fabric/language-preparation.ts';
import { compareParityEvidence } from '../server/integration-fabric/integration-laboratory.ts';
import { planBundle, planSubstitution } from '../server/integration-fabric/bundle-planning.ts';

// Local developer command, never a runtime or approval boundary.
// Node 22: node --experimental-transform-types scripts/fabric-prepare.mjs prepare candidate.json source.zip
//          node --experimental-transform-types scripts/fabric-prepare.mjs registry registry.json capability.id
//          node --experimental-transform-types scripts/fabric-prepare.mjs package package.json source.zip
//          node --experimental-transform-types scripts/fabric-prepare.mjs languages inventory.json
//          node --experimental-transform-types scripts/fabric-prepare.mjs parity observations.json
//          node --experimental-transform-types scripts/fabric-prepare.mjs bundle bundle.json
//          node --experimental-transform-types scripts/fabric-prepare.mjs substitute contracts.json
const JSON_LIMIT = 2 * 1024 * 1024;
const SOURCE_LIMIT = 32 * 1024 * 1024;
function readBounded(path, limit) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit) throw Error('file bounds');
    const result = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < result.length) {
      const count = readSync(fd, result, offset, result.length - offset, null);
      if (!count) break;
      offset += count;
    }
    if (offset !== stat.size) throw Error('file changed');
    return result.subarray(0, offset);
  } finally { closeSync(fd); }
}
function readJson(path) {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readBounded(path, JSON_LIMIT)));
}
function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function preparation(input, source) {
  const result = prepareIntegrationCandidate({ ...input, sourceBytes: source });
  return { ...result, errors: [...new Set(result.errors.map(error => error.split(':', 1)[0]))].sort() };
}
function run(args) {
  const [mode, file, target] = args;
  const twoArgumentModes = ['languages', 'parity', 'bundle', 'substitute'];
  if (args.length !== (twoArgumentModes.includes(mode) ? 2 : 3)) throw Error('usage');
  const evidenceAuthority = 'caller-supplied';
  if (mode === 'languages') return { mode, ...prepareLanguages(readJson(file)), evidenceAuthority };
  if (mode === 'parity') {
    const report = compareParityEvidence(readJson(file));
    return { mode, ...report, parityStatus: report.status, status: report.status === 'match' ? 'candidate' : report.status === 'invalid' ? 'invalid' : 'blocked', evidenceAuthority };
  }
  if (mode === 'bundle') return { mode, ...planBundle(readJson(file)), evidenceAuthority };
  if (mode === 'substitute') return { mode, ...planSubstitution(readJson(file)), evidenceAuthority };
  if (mode === 'package') {
    const input = readJson(file);
    if (!exactKeys(input, ['passport', 'capabilityRequirements', 'canonicalSnapshot', 'inventory'])) throw Error('shape');
    const { inventory, ...factoryInput } = input;
    const result = preparation(factoryInput, readBounded(target, SOURCE_LIMIT));
    if (result.status !== 'candidate') return { mode, ...result, languages: [], evidenceAuthority };
    const languages = prepareLanguages(inventory);
    if (languages.status !== 'candidate') return { mode, status: 'blocked', errors: languages.errors, dependencyOrder: [], languages: [], activationAllowed: false, evidenceAuthority };
    const pathways = languages.candidates.map(candidate => candidate.language === 'typescript' ? 'native' : candidate.language);
    const expected = pathways.length > 1 ? 'mixed' : pathways[0];
    if (input.passport.pathway !== expected) return { mode, status: 'blocked', errors: ['package.pathwayMismatch'], dependencyOrder: [], languages: [], activationAllowed: false, evidenceAuthority };
    return { mode, ...result, languages: languages.candidates, evidenceAuthority, pendingEvidence: ['inventory-to-source-binding', 'original-tests', 'canonical-owner-review'] };
  }
  if (mode === 'prepare') {
    const input = readJson(file);
    const keys = ['passport', 'capabilityRequirements', 'canonicalSnapshot'];
    if (!exactKeys(input, keys)) throw Error('shape');
    return { mode, ...preparation(input, readBounded(target, SOURCE_LIMIT)), evidenceAuthority };
  }
  if (mode === 'registry') {
    const report = analyseDevelopmentRegistry(readJson(file), target);
    return { mode, status: report.blockers.length || report.collisions.length || !report.impactComplete ? 'blocked' : 'candidate',
      blockers: report.blockers, collisionCount: report.collisions.length, impacted: report.impacted,
      impactComplete: report.impactComplete, projectedCount: report.snapshot.length, activationAllowed: false, evidenceAuthority: 'caller-supplied' };
  }
  throw Error('usage');
}
try {
  const result = run(process.argv.slice(2));
  process.stdout.write(JSON.stringify(result) + '\n');
  process.exitCode = result.status === 'candidate' ? 0 : result.status === 'invalid' ? 2 : 1;
} catch {
  process.stdout.write(JSON.stringify({ status: 'invalid', errors: ['cli.input'], activationAllowed: false }) + '\n');
  process.exitCode = 2;
}
