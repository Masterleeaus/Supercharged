// Issue #15: the explicit-any ratchet fails only on `any` that a change adds, and honours the escape hatch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const script = path.resolve('scripts/check-any-ratchet.mjs');

function repo(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'any-ratchet-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  mkdirSync(path.join(dir, 'server'), { recursive: true });
  writeFileSync(path.join(dir, 'server/a.ts'), 'export const old: any = 1;\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  git('branch', 'base');
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  git('add', '.');
  git('commit', '-qm', 'change');
  return dir;
}

function run(dir, ...args) {
  return spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' });
}

test('a change that adds explicit any fails the ratchet', () => {
  const dir = repo({ 'server/b.ts': 'export function f(x: any) { return x as any; }\n' });
  try {
    const out = run(dir, 'base');
    assert.equal(out.status, 1);
    assert.match(out.stderr, /server\/b\.ts:1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('existing any is not counted against a change that adds none', () => {
  const dir = repo({ 'server/b.ts': 'export function f(x: unknown) { return x; }\n' });
  try {
    assert.equal(run(dir, 'base').status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the ratchet-allow-any comment lets a justified line through, and files outside scope are ignored', () => {
  const dir = repo({
    'server/b.ts': 'export const v = JSON.parse("1") as any; // ratchet-allow-any: third-party payload\n',
    'scripts/c.ts': 'export const w: any = 2;\n',
  });
  try {
    assert.equal(run(dir, 'base').status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('moved lines are not new: moving an any line to another file passes, adding a second copy fails', () => {
  const moved = repo({ 'server/a.ts': 'export const keep = 1;\n', 'server/b.ts': 'export const old: any = 1;\n' });
  try {
    assert.equal(run(moved, 'base').status, 0);
  } finally {
    rmSync(moved, { recursive: true, force: true });
  }
  const copied = repo({ 'server/a.ts': 'export const keep = 1;\n', 'server/b.ts': 'export const old: any = 1;\nexport const old: any = 1;\n' });
  try {
    const out = run(copied, 'base');
    assert.equal(out.status, 1);
    assert.match(out.stderr, /1 new explicit any/);
  } finally {
    rmSync(copied, { recursive: true, force: true });
  }
});

test('--count reports the total and never fails', () => {
  const dir = repo({ 'server/b.ts': 'export const v: any = 2;\n' });
  try {
    const out = run(dir, '--count');
    assert.equal(out.status, 0);
    assert.match(out.stdout, /explicit any occurrences .*: 2/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the ceiling: at or below passes, above fails, a broken ceiling file fails', () => {
  const dir = repo({ 'server/b.ts': 'export const two: any = 2;\n' });
  try {
    const ceiling = (n) => {
      writeFileSync(path.join(dir, 'ceiling.json'), JSON.stringify({ ceiling: n }));
      return run(dir, '--count', '--ceiling', 'ceiling.json');
    };
    assert.equal(ceiling(2).status, 0);
    const lower = ceiling(3);
    assert.equal(lower.status, 0);
    assert.match(lower.stdout, /Lower the ceiling to 2/);
    const above = ceiling(1);
    assert.equal(above.status, 1);
    assert.match(above.stderr, /above the ceiling of 1/);
    assert.equal(ceiling('many').status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the repository stays at or below its recorded ceiling', () => {
  const out = spawnSync(process.execPath, [script, '--count', '--ceiling', 'scripts/any-ceiling.json'], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
});
