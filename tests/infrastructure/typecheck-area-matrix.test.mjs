// Drift guard for the required per-area typecheck matrix (issue #122).
// Every area in scripts/typecheck-area.mjs that has files must be a gating check in
// .github/workflows/pr-checks.yml (job "typecheck-required"), and the matrix must not list an area twice
// or list an area the script does not know. An area with no files is the only allowed exception.
// Run: node --test tests/infrastructure/typecheck-area-matrix.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {AREAS, areaFiles} from '../../scripts/typecheck-area.mjs';

const WORKFLOW = fileURLToPath(new URL('../../.github/workflows/pr-checks.yml', import.meta.url));

// Read only the required job, then its grouped matrix. Validate every group before flattening.
function requiredJob() {
  const workflow = readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n');
  const job = /^ {2}typecheck-required:\s*\n([\s\S]*?)(?=^ {2}[\w-]+:\s*$|(?![\s\S]))/m.exec(workflow);
  assert.ok(job, 'typecheck-required job is missing from pr-checks.yml');
  return job[1];
}

function matrixGroups() {
  const job = requiredJob();
  const matrix = /^      matrix:\s*\n        include:\s*\n([\s\S]*?)(?=^    steps:)/m.exec(job);
  assert.ok(matrix, 'typecheck-required job has no grouped area matrix');
  const lines = matrix[1].trimEnd().split('\n');
  assert.ok(lines.length > 0 && lines.length % 2 === 0, 'malformed or empty matrix');
  const groups = [];
  for (let i = 0; i < lines.length; i += 2) {
    const group = /^ {10}- group: ([\w-]+)\s*$/.exec(lines[i]);
    const areas = /^ {12}areas: (\S+(?: \S+)*)\s*$/.exec(lines[i + 1]);
    assert.ok(group && areas, 'each matrix group must have a name and non-empty area list');
    groups.push({ name: group[1], areas: areas[1].split(' ') });
  }
  return groups;
}

function matrixAreas() {
  return matrixGroups().flatMap(group => group.areas);
}

test('group names are unique and each group executes every listed area with a failing exit status on error', () => {
  const groups = matrixGroups();
  assert.equal(new Set(groups.map(group => group.name)).size, groups.length);
  const job = requiredJob();
  assert.match(job, /TYPECHECK_AREAS: \$\{\{ matrix\.areas \}\}/);
  assert.match(job, /for area in \$TYPECHECK_AREAS; do/);
  assert.match(job, /node scripts\/typecheck-area\.mjs "\$area" \|\| status=1/);
  assert.match(job, /exit "\$status"/);
  assert.doesNotMatch(job, /continue-on-error:/);
});

test('the required matrix lists each area once', () => {
  const areas = matrixAreas();
  assert.ok(areas.length > 0, 'matrix is empty');
  assert.equal(new Set(areas).size, areas.length, `duplicate area in matrix: ${areas.join(', ')}`);
});

test('every matrix entry is an area the script knows', () => {
  for (const area of matrixAreas()) {
    assert.ok(Object.hasOwn(AREAS, area), `matrix area "${area}" is not defined in scripts/typecheck-area.mjs`);
  }
});

test('every non-empty area is a gating check; only empty areas may be left out', () => {
  const matrix = new Set(matrixAreas());
  const missing = Object.keys(AREAS).filter((area) => !matrix.has(area) && areaFiles(area).length > 0);
  assert.deepEqual(missing, [], `areas with files but not in the required matrix: ${missing.join(', ')}`);
});

test('server/types stays out of the matrix because it has no files to check', () => {
  assert.equal(areaFiles('server/types').length, 0);
  assert.ok(!matrixAreas().includes('server/types'));
});
