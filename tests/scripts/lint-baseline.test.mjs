// Issue #699: the lint ratchet. Pure functions only; the full ESLint run happens in the Lint workflow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { compare, countErrors, total, assertNoBaselineIncrease, readBaseBaseline } from '../../scripts/check-lint-baseline.mjs';
import { gitignoreToGlobs } from '../../eslint.config.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('errors are counted per file and rule; warnings are not', () => {
  const counts = countErrors(
    [
      {
        filePath: '/repo/b.ts',
        messages: [
          { severity: 2, ruleId: 'semi' },
          { severity: 2, ruleId: 'semi' },
          { severity: 1, ruleId: 'prefer-const' },
          { severity: 2, ruleId: null },
        ],
      },
      { filePath: '/repo/a.ts', messages: [{ severity: 2, ruleId: 'no-var' }] },
      { filePath: '/repo/clean.ts', messages: [{ severity: 1, ruleId: 'eqeqeq' }] },
    ],
    '/repo',
  );
  assert.deepEqual(counts, { 'a.ts': { 'no-var': 1 }, 'b.ts': { 'parse-error': 1, semi: 2 } });
  assert.deepEqual(Object.keys(counts), ['a.ts', 'b.ts']);
  assert.equal(total(counts), 4);
});

test('a new error, a new rule in an old file, or more of one rule fails', () => {
  const baseline = { 'a.ts': { semi: 2 } };
  assert.deepEqual(compare(baseline, { 'a.ts': { semi: 3 } }).worse, ['a.ts: semi 2 -> 3']);
  assert.deepEqual(compare(baseline, { 'a.ts': { semi: 2, 'no-var': 1 } }).worse, ['a.ts: no-var 0 -> 1']);
  assert.deepEqual(compare(baseline, { 'a.ts': { semi: 2 }, 'new.ts': { radix: 1 } }).worse, ['new.ts: radix 0 -> 1']);
});

test('fewer errors pass and are reported so the baseline can go down', () => {
  const baseline = { 'a.ts': { semi: 2 }, 'b.ts': { radix: 1 } };
  const { worse, better } = compare(baseline, { 'a.ts': { semi: 1 } });
  assert.deepEqual(worse, []);
  assert.deepEqual(better, ['a.ts: semi 2 -> 1', 'b.ts: radix 1 -> 0']);
  assert.deepEqual(compare(baseline, baseline), { worse: [], better: [] });
});

test('gitignore lines become ESLint globs', () => {
  assert.deepEqual(gitignoreToGlobs('# comment\n\ndist/\n/node_modules\n*.log\nserver/db.js\n!keep.log\n'), [
    '**/dist/**',
    'node_modules', 'node_modules/**',
    '**/*.log', '**/*.log/**',
    'server/db.js', 'server/db.js/**',
    '!**/keep.log', '!**/keep.log/**',
  ]);
});

test('the config ignores git-ignored build output, the handoff folder and vendored code', () => {
  const config = read('eslint.config.js');
  assert.match(config, /\.\.\.gitignored/);
  assert.match(config, /"_TITAN_HANDOFF\/"/);
  assert.match(config, /"vendor\/"/);
  assert.match(read('.gitignore'), /^server\/storage\.js$/m, 'generated server files stay listed in .gitignore');
});

test('the baseline has no ignored paths and only error counts', () => {
  const baseline = JSON.parse(read('scripts/lint-baseline.json'));
  const files = Object.keys(baseline);
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.doesNotMatch(file, /^(_TITAN_HANDOFF|vendor|dist|node_modules)\//, file);
    for (const n of Object.values(baseline[file])) assert.ok(Number.isInteger(n) && n > 0, file);
  }
});

test('the Lint workflow gates pull requests and main pushes with the ratchet', () => {
  const wf = read('.github/workflows/lint.yml');
  assert.match(wf, /pull_request:\n\s+branches: \[main\]/);
  assert.match(wf, /push:\n\s+branches: \[main\]/);
  assert.match(wf, /run: node scripts\/check-lint-baseline\.mjs/);
  assert.doesNotMatch(wf, /--update/);
});

test('allowances can decrease but cannot be transferred across files or rules', () => {
  const original = { 'a.ts': { semi: 4, radix: 1 } };
  assert.doesNotThrow(() => assertNoBaselineIncrease(original, { 'a.ts': { semi: 2 } }));
  assert.throws(() => assertNoBaselineIncrease(original, { 'a.ts': { semi: 1 }, 'b.ts': { semi: 1 } }), /b\.ts: semi 0 -> 1/);
  assert.throws(() => assertNoBaselineIncrease(original, { 'a.ts': { semi: 1, radix: 2 } }), /radix 1 -> 2/);
});

test('CI reads the committed base baseline, not working tree or candidate baseline', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'lint-base-'));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  try {
    git('init', '-q');
    mkdirSync(join(cwd, 'scripts'));
    const file = join(cwd, 'scripts/lint-baseline.json');
    writeFileSync(file, '{"a.ts":{"semi":2}}');
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    writeFileSync(file, '{"a.ts":{"semi":3}}');
    assert.deepEqual(readBaseBaseline(base, cwd), { 'a.ts': { semi: 2 } });
    assert.throws(() => assertNoBaselineIncrease(readBaseBaseline(base, cwd), JSON.parse(readFileSync(file, 'utf8'))), /semi 2 -> 3/);
    assert.throws(() => readBaseBaseline('HEAD', cwd), /full Git commit SHA/);
    assert.throws(() => readBaseBaseline('0'.repeat(40), cwd), /nonzero/);
    assert.throws(() => readBaseBaseline('f'.repeat(40), cwd), /Cannot read/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('workflow uses the exact PR base or prior push SHA and fetches that revision', () => {
  const wf = read('.github/workflows/lint.yml');
  assert.equal((wf.match(/github\.event\.pull_request\.base\.sha \|\| github\.event\.before/g) || []).length, 2);
  assert.match(wf, /git fetch --no-tags --depth=1 origin "\$LINT_BASE_SHA"/);
});
