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
 *   Static destructured keys directly bound from either env object
 * Comments, plain strings, write-only assignments, aliases, computed keys and whole-object
 * forwarding are not counted. This is syntactic coverage, not runtime or deploy verification. Injected
 * environment objects and computed aliases are outside the scan; a focused #1051 test pins the
 * staging-required CHATBOT_SECRET_KEY contract.
 * Test files (*.test.*, *.spec.*, __tests__) are skipped.
 *
 * A name counts as documented when `.env.example` has a line `NAME=` or a commented `# NAME=`.
 *
 * Names that are read in code but intentionally absent from the template go in
 * scripts/env-example-allowlist.json, each with a reason. An allowlist entry must still be read in
 * code and must still be missing from the template; otherwise it is stale and the check fails.
 *
 * Standalone diagnostic (requires the repo's locked developer dependencies; not a CI gate):
 *   node scripts/check-env-example.mjs
 * Exit 0 when the template covers every name read in code and the allowlist is accurate, 1 when it
 * does not, 2 when the allowlist file is invalid.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_SCAN_DIRS = ['server', 'client', 'shared'];
export const EXAMPLE_FILE = '.env.example';
export const ALLOWLIST_FILE = 'scripts/env-example-allowlist.json';

const SOURCE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '__tests__']);
const NAME_RE = /^[A-Z][A-Z0-9_]*$/;

function staticKey(node) {
  if (!node) return undefined;
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return node.text;
  if (ts.isComputedPropertyName(node) && ts.isStringLiteralLike(node.expression)) {
    return node.expression.text;
  }
  return undefined;
}

function accessKey(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
  return undefined;
}

function accessBase(node) {
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return node.expression;
  return undefined;
}

function envKind(node) {
  if (!node || accessKey(node) !== 'env') return undefined;
  const base = accessBase(node);
  if (!base) return undefined;
  if (ts.isIdentifier(base) && base.text === 'process') return 'server';
  if (ts.isMetaProperty(base) && base.keywordToken === ts.SyntaxKind.ImportKeyword && base.name.text === 'meta') return 'vite';
  return undefined;
}

/** Return statically named environment reads with 1-based lines, ordered by source position. */
export function extractReadNames(source, filename = 'source.ts') {
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const found = [];
  function record(kind, name, node) {
    if (!kind || !name || !NAME_RE.test(name) || (kind === 'vite' && !name.startsWith('VITE_'))) return;
    const position = node.getStart(tree);
    found.push({ name, position, line: tree.getLineAndCharacterOfPosition(position).line + 1 });
  }
  function visit(node) {
    const parent = node.parent;
    const writeOnly = parent && ts.isBinaryExpression(parent) && parent.left === node &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
    if (!writeOnly) record(envKind(accessBase(node)), accessKey(node), node);
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
      const kind = envKind(node.initializer);
      for (const item of node.name.elements) {
        if (!item.dotDotDotToken) record(kind, staticKey(item.propertyName ?? item.name), item);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return found.sort((a, b) => a.position - b.position).map(({ name, line }) => ({ name, line }));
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
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const entry = item.name;
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    if (item.isDirectory()) {
      walk(full, files);
      continue;
    }
    if (!item.isFile()) continue;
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
    for (const { name, line } of extractReadNames(readFileSync(file, 'utf8'), file)) {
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
