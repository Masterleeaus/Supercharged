/**
 * Lint ratchet (issue #699).
 *
 * `eslint .` reports about 2,300 errors that predate this check, mostly a missing semicolon. Fixing them
 * all at once would touch hundreds of files that other people are working in. Instead this check records
 * today's errors in scripts/lint-baseline.json and fails when any file gains an error:
 *
 *   - a new error in a file, or a rule, that had none;
 *   - more errors of one rule in one file than the baseline allows.
 *
 * Fewer errors always pass. Run with --update after fixing some, so the baseline goes down and the
 * fixed errors cannot come back. Warnings are not counted.
 *
 * Usage:
 *   node scripts/check-lint-baseline.mjs            check against the baseline (CI)
 *   node scripts/check-lint-baseline.mjs --update   lower the baseline from the current tree
 * CI sets LINT_BASE_SHA to the exact target revision; baseline increases are forbidden.
 * Exit 0 when nothing got worse, 1 when something did, 2 when ESLint could not run.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE_PATH = resolve(root, 'scripts/lint-baseline.json');

/** Counts errors per file and rule from ESLint's JSON output. Parse errors count under "parse-error". */
export function countErrors(results, base = root) {
  const counts = {};
  for (const result of results) {
    const file = relative(base, result.filePath).split('\\').join('/');
    for (const message of result.messages) {
      if (message.severity !== 2) continue;
      const rule = message.ruleId ?? 'parse-error';
      counts[file] ??= {};
      counts[file][rule] = (counts[file][rule] ?? 0) + 1;
    }
  }
  return sortCounts(counts);
}

export function sortCounts(counts) {
  const sorted = {};
  for (const file of Object.keys(counts).sort()) {
    sorted[file] = {};
    for (const rule of Object.keys(counts[file]).sort()) sorted[file][rule] = counts[file][rule];
  }
  return sorted;
}

export function total(counts) {
  let sum = 0;
  for (const rules of Object.values(counts)) for (const n of Object.values(rules)) sum += n;
  return sum;
}

/** Compares current counts with the baseline. Returns the lines that got worse and those that got better. */
export function compare(baseline, current) {
  const worse = [];
  const better = [];
  for (const [file, rules] of Object.entries(current)) {
    for (const [rule, n] of Object.entries(rules)) {
      const allowed = baseline[file]?.[rule] ?? 0;
      if (n > allowed) worse.push(`${file}: ${rule} ${allowed} -> ${n}`);
      else if (n < allowed) better.push(`${file}: ${rule} ${allowed} -> ${n}`);
    }
  }
  for (const [file, rules] of Object.entries(baseline)) {
    for (const [rule, allowed] of Object.entries(rules)) {
      if (!current[file]?.[rule]) better.push(`${file}: ${rule} ${allowed} -> 0`);
    }
  }
  return { worse: worse.sort(), better: better.sort() };
}

/** Read the baseline at the trusted CI base revision, never from a user-supplied path. */
export function readBaseBaseline(sha, cwd = root) {
  if (!/^[a-f0-9]{40}$/i.test(sha) || /^0{40}$/.test(sha)) {
    throw new Error('A nonzero full Git commit SHA is required for LINT_BASE_SHA.');
  }
  const result = spawnSync('git', ['show', `${sha}:scripts/lint-baseline.json`], {
    cwd,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error('Cannot read the lint baseline at the trusted base revision.');
  }
  return JSON.parse(result.stdout);
}

/** Reject new or increased allowances even when the total count decreases. */
export function assertNoBaselineIncrease(previous, candidate) {
  const { worse } = compare(previous, candidate);
  if (worse.length) {
    throw new Error(`Lint baseline increases are forbidden:\n${worse.join('\n')}`);
  }
}

function runEslint() {
  const bin = resolve(root, 'node_modules/eslint/bin/eslint.js');
  const result = spawnSync(process.execPath, [bin, '.', '--quiet', '--format', 'json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
  });
  // ESLint exits 1 when it finds errors, which is expected here; 2 means it could not run.
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`eslint exited ${result.status}: ${(result.stderr || '').slice(0, 2000)}`);
  }
  return JSON.parse(result.stdout);
}

function main() {
  let current;
  let baseline;
  try {
    baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
    if (process.env.LINT_BASE_SHA !== undefined) {
      assertNoBaselineIncrease(readBaseBaseline(process.env.LINT_BASE_SHA), baseline);
    }
    current = countErrors(runEslint());
  } catch (error) {
    console.error(`LINT CHECK COULD NOT RUN: ${error.message}`);
    process.exitCode = 2;
    return;
  }
  if (process.argv.includes('--update')) {
    try {
      assertNoBaselineIncrease(baseline, current);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
      return;
    }
    writeFileSync(BASELINE_PATH, `${JSON.stringify(current, null, 2)}\n`);
    console.log(`Baseline written: ${total(current)} errors in ${Object.keys(current).length} files.`);
    return;
  }
  const { worse, better } = compare(baseline, current);
  console.log(`Lint errors: ${total(current)} now, ${total(baseline)} in the baseline.`);
  if (better.length) {
    console.log(`${better.length} file and rule counts went down. Run "node scripts/check-lint-baseline.mjs --update" to lock them in.`);
  }
  if (worse.length) {
    console.error('LINT CHECK FAILED: these files have new ESLint errors (run "npx eslint <file>" to see them):');
    for (const line of worse) console.error(`  ${line}`);
    process.exitCode = 1;
    return;
  }
  console.log('LINT CHECK PASSED: no file has more errors than the baseline.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
