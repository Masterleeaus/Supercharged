// Issue #133: archives, logs, pid files, build output and real environment files must not be tracked again,
// and the ignore rules that keep them out must stay in .gitignore.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

function trackedFiles() {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      .split('\0')
      .filter(Boolean);
  } catch {
    return null;
  }
}

// Example env files are documentation and allowed; any other .env file is not.
const FORBIDDEN = [
  [/\.(zip|7z|rar|tar|tgz|tar\.gz)$/i, 'archive'],
  [/\.log$/i, 'log file'],
  [/\.pid$/i, 'pid file'],
  [/(^|\/)dist\//, 'build output'],
  [/(^|\/)\.env(\.(?!example$|sample$|template$)[^/]+)?$/, 'environment file'],
];

export function forbiddenTracked(files) {
  const found = [];
  for (const file of files) {
    for (const [pattern, kind] of FORBIDDEN) {
      if (pattern.test(file)) found.push(`${file} (${kind})`);
    }
  }
  return found;
}

test('no archive, log, pid, build output or environment file is tracked', (t) => {
  const files = trackedFiles();
  if (files === null) return t.skip('git is not available');
  assert.ok(files.length > 100, 'git ls-files sees the repository');
  assert.deepEqual(forbiddenTracked(files), []);
});

test('the rule catches each kind and allows example env files', () => {
  assert.deepEqual(
    forbiddenTracked(['Desk.zip', 'desk.log', 'desk.pid', 'dist/index.js', '.env', '.env.production', 'a/.env.local']).length,
    7,
  );
  assert.deepEqual(forbiddenTracked(['.env.example', 'Dockerfile', 'server/index.ts', 'docs/logging.md']), []);
});

test('.gitignore keeps archives, logs, pid files, env files and dist out', () => {
  const lines = readFileSync(new URL('../../.gitignore', import.meta.url), 'utf8').split(/\r?\n/).map((l) => l.trim());
  for (const rule of ['.env', '.env.*', '*.zip', '*.log', '*.pid', 'dist/']) {
    assert.ok(lines.includes(rule), `.gitignore has ${rule}`);
  }
});
