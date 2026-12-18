/**
 * Environment template drift check (issue #1051).
 *
 * Every environment variable that the server and client code read must be named in `.env.example`,
 * either set or commented out, so an operator copying the template can see every setting. This check
 * collects the names read in code and fails when one is missing from the template.
 *
 * Names read in code:
 *   process.env.NAME, process.env['NAME'], process.env["NAME"]
 *   import.meta.env.VITE_NAME, import.meta.env['VITE_NAME'] (Vite exposes only VITE_ names)
 * Dynamic reads (process.env[someVar]) and destructuring (const { X } = process.env) are not seen.
 * Test files (*.test.*, *.spec.*, __tests__) are skipped.
 *
 * A name counts as documented when `.env.example` has a line `NAME=` or a commented `# NAME=`.
 *
 * Names that are read in code but intentionally absent from the template go in
 * scripts/env-example-allowlist.json, each with a reason. An allowlist entry must still be read in
 * code and must still be missing from the template; otherwise it is stale and the check fails.
 *
 * Usage:
 *   node scripts/check-env-example.mjs
 * Exit 0 when the template covers every name read in code and the allowlist is accurate, 1 when it
 * does not, 2 when the allowlist file is invalid.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_SCAN_DIRS = ['server', 'client', 'shared'];
export const EXAMPLE_FILE = '.env.example';
export const ALLOWLIST_FILE = 'scripts/env-example-allowlist.json';

const SOURCE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '__tests__']);
const NAME_RE = /^[A-Z][A-Z0-9_]*$/;

const READ_PATTERNS = [
  /\bprocess\.env\.([A-Za-z_][A-Za-z0-9_]*)\b/g,
  /\bprocess\.env\[\s*(['"`])([A-Za-z_][A-Za-z0-9_]*)\1\s*\]/g,
  /\bimport\.meta\.env\.(VITE_[A-Za-z0-9_]+)\b/g,
  /\bimport\.meta\.env\[\s*(['"`])(VITE_[A-Za-z0-9_]+)\1\s*\]/g,
];

/**
 * Returns each env name read in one source text with its 1-based line number, first occurrence first.
 * @returns {Array<{name: string, line: number}>}
 */
export function extractReadNames(source) {
  const found = [];
  for (const pattern of READ_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      const name = match[2] ?? match[1];
      const line = source.slice(0, match.index).split('\n').length;
      found.push({ name, line });
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

/** Names documented in the template, set or commented out (`NAME=` or `# NAME=`). */
export function parseExampleNames(text) {
  const names = new Set();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*#?\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/.exec(line);
    if (match) names.add(match[1]);
  }
  return names;
}

/**
 * Validates the allowlist document and returns a Map of name to reason.
 * Throws an Error naming the first problem found.
 */
export function parseAllowlist(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (error) {
    throw new Error(`allowlist is not valid JSON: ${error.message}`);
  }
  if (!doc || !Array.isArray(doc.entries)) throw new Error('allowlist must have an "entries" array');
  const allowed = new Map();
  for (const entry of doc.entries) {
    if (!entry || typeof entry.name !== 'string' || !NAME_RE.test(entry.name)) {
      throw new Error(`allowlist entry has an invalid name: ${JSON.stringify(entry?.name)}`);
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      throw new Error(`allowlist entry ${entry.name} needs a non-empty reason`);
    }
    if (allowed.has(entry.name)) throw new Error(`allowlist lists ${entry.name} twice`);
    allowed.set(entry.name, entry.reason);
  }
  return allowed;
}

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, files);
      continue;
    }
    const dot = entry.lastIndexOf('.');
    if (dot < 0 || !SOURCE_EXT.has(entry.slice(dot))) continue;
    if (/\.(test|spec)\./.test(entry)) continue;
    files.push(full);
  }
  return files;
}

/**
 * Collects every env name read under the scan directories.
 * @returns {Map<string, string>} name to the first location "relative/path:line".
 */
export function collectReadNames(root = ROOT, scanDirs = DEFAULT_SCAN_DIRS) {
  const locations = new Map();
  const files = [];
  for (const dir of scanDirs) {
    const full = resolve(root, dir);
    if (existsSync(full)) walk(full, files);
  }
  files.sort();
  for (const file of files) {
    const rel = relative(root, file).split(sep).join('/');
    for (const { name, line } of extractReadNames(readFileSync(file, 'utf8'))) {
      if (!locations.has(name)) locations.set(name, `${rel}:${line}`);
    }
  }
  return locations;
}

/**
 * Compares names read in code with the template and the allowlist.
 * @returns {{ read: number, documented: number, missing: Array<{name, location}>,
 *   allowlisted: string[], stale: Array<{name, problem}> }}
 */
export function checkEnvExample({ root = ROOT, scanDirs = DEFAULT_SCAN_DIRS, examplePath, allowlistPath } = {}) {
  const exampleText = readFileSync(examplePath ?? resolve(root, EXAMPLE_FILE), 'utf8');
  const allowlistText = readFileSync(allowlistPath ?? resolve(root, ALLOWLIST_FILE), 'utf8');
  const allowed = parseAllowlist(allowlistText);
  const documented = parseExampleNames(exampleText);
  const read = collectReadNames(root, scanDirs);

  const missing = [];
  const allowlisted = [];
  for (const [name, location] of read) {
    if (documented.has(name)) continue;
    if (allowed.has(name)) allowlisted.push(name);
    else missing.push({ name, location });
  }

  const stale = [];
  for (const name of allowed.keys()) {
    if (!read.has(name)) stale.push({ name, problem: 'not read in scanned code' });
    else if (documented.has(name)) stale.push({ name, problem: 'already in the template' });
  }

  return {
    read: read.size,
    documented: documented.size,
    missing,
    allowlisted: allowlisted.sort(),
    stale,
  };
}

function main() {
  let result;
  try {
    result = checkEnvExample();
  } catch (error) {
    console.error(`check-env-example: ${error.message}`);
    process.exit(2);
  }
  console.log(
    `check-env-example: ${result.read} names read in code, ${result.documented} names in ${EXAMPLE_FILE}, ` +
      `${result.allowlisted.length} allowlisted`,
  );
  for (const { name, location } of result.missing) {
    console.error(`  missing from ${EXAMPLE_FILE}: ${name} (first read at ${location})`);
  }
  for (const { name, problem } of result.stale) {
    console.error(`  stale allowlist entry ${name}: ${problem}; remove it from ${ALLOWLIST_FILE}`);
  }
  if (result.missing.length || result.stale.length) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
