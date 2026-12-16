import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { compareParityEvidence } from '../server/integration-fabric/integration-laboratory.ts';

const artifactLimit = 32 * 1024 * 1024;
function readBounded(path, limit) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size === 0 || stat.size > limit) throw Error('evidence.file');
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (!count) break;
      offset += count;
    }
    if (offset !== stat.size) throw Error('evidence.file');
    return bytes.subarray(0, offset);
  } finally { closeSync(fd); }
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const pendingEvidence = ['verified-observation-provenance', 'original-test-execution', 'mounted-workflow', 'canonical-owner-review'];
function validate(args) {
  if (args.length !== 3) throw Error('evidence.arguments');
  const [reference, candidate, evidence] = args;
  const referenceDigest = digest(readBounded(reference, artifactLimit));
  const candidateDigest = digest(readBounded(candidate, artifactLimit));
  const report = compareParityEvidence(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readBounded(evidence, 2 * 1024 * 1024))));
  const base = { referenceDigest, candidateDigest, activationAllowed: false, pendingEvidence };
  if (report.status === 'invalid') return { ...base, status: 'invalid', errors: report.errors, fixtureCount: 0, artifactBinding: false };
  if (report.referenceDigest !== referenceDigest || report.candidateDigest !== candidateDigest) return { ...base, status: 'blocked', errors: ['evidence.artifactMismatch'], fixtureCount: report.cases.length, artifactBinding: false };
  const failures = report.cases.filter(item => !item.parity || !item.referenceMatches || !item.candidateMatches).length;
  return { ...base, status: failures ? 'blocked' : 'evidence-match', errors: failures ? ['evidence.parityMismatch'] : [], fixtureCount: report.cases.length, failedCount: failures, artifactBinding: true };
}
try {
  const result = validate(process.argv.slice(2));
  process.stdout.write(JSON.stringify(result) + '\n');
  process.exitCode = result.status === 'evidence-match' ? 0 : result.status === 'invalid' ? 2 : 1;
} catch {
  process.stdout.write(JSON.stringify({ status: 'invalid', errors: ['evidence.input'], activationAllowed: false }) + '\n');
  process.exitCode = 2;
}
