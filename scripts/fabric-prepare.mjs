import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { prepareIntegrationCandidate } from '../server/integration-fabric/integration-factory.ts';
import { analyseDevelopmentRegistry } from '../server/integration-fabric/registry-projection.ts';

// Local developer command, never a runtime or approval boundary.
// Node 22: node --experimental-transform-types scripts/fabric-prepare.mjs prepare candidate.json source.zip
//          node --experimental-transform-types scripts/fabric-prepare.mjs registry registry.json capability.id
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
function run(args) {
  if (args.length !== 3) throw Error('usage');
  const [mode, file, target] = args;
  if (mode === 'prepare') {
    const input = readJson(file);
    const keys = ['passport', 'capabilityRequirements', 'canonicalSnapshot'];
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) throw Error('shape');
    const result = prepareIntegrationCandidate({ ...input, sourceBytes: readBounded(target, SOURCE_LIMIT) });
    // Graph errors may include caller-supplied versions. Expose categories only.
    return { mode, ...result, errors: [...new Set(result.errors.map(error => error.split(':', 1)[0]))].sort(), evidenceAuthority: 'caller-supplied' };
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
  process.exitCode = result.status === 'candidate' ? 0 : 1;
} catch {
  process.stdout.write(JSON.stringify({ status: 'invalid', errors: ['cli.input'], activationAllowed: false }) + '\n');
  process.exitCode = 2;
}
