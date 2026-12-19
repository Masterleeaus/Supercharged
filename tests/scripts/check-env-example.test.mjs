// Issue #1051: the .env.example drift check. Uses node:test and the repo's pinned TypeScript parser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ROOT,
  checkEnvExample,
  extractReadNames,
  parseAllowlist,
  parseExampleNames,
} from '../../scripts/check-env-example.mjs';

const names = (source) => extractReadNames(source).map((r) => r.name);

test('extracts process.env reads in dot and bracket forms', () => {
  const source = [
    'const a = process.env.DATABASE_URL;',
    "const b = process.env['JWT_SECRET'];",
    'const c = process.env["SMTP_HOST"];',
    'const d = process.env[someVar];',
  ].join('\n');
  assert.deepEqual(names(source), ['DATABASE_URL', 'JWT_SECRET', 'SMTP_HOST']);
});

test('extracts only VITE_ names from import.meta.env', () => {
  const source = [
    'const a = import.meta.env.VITE_ENABLE_CHATBOT_INBOX;',
    "const b = import.meta.env['VITE_CHATBOT_WIDGET_BASE_URL'];",
    'const c = import.meta.env.MODE;',
    'const d = import.meta.env.BASE_URL;',
  ].join('\n');
  assert.deepEqual(names(source), ['VITE_ENABLE_CHATBOT_INBOX', 'VITE_CHATBOT_WIDGET_BASE_URL']);
});

test('reports the 1-based line of each read, in source order', () => {
  const source = 'const x = 1;\n\nconst y = process.env.PORT;\nconst z = process.env.LOG_LEVEL;\n';
  assert.deepEqual(extractReadNames(source), [
    { name: 'PORT', line: 3 },
    { name: 'LOG_LEVEL', line: 4 },
  ]);
});

test('template names count when set or commented out, and prose is ignored', () => {
  const text = [
    '# Copy to .env and fill in. Never commit real values.',
    'DATABASE_URL=postgres://user:pass@host/db',
    '# JWT_SECRET=',
    '#SESSION_SECRET=',
    '  export SMTP_HOST=smtp.example.com',
    '# Front Desk connection. Central sign-in was removed (#471).',
    'lowercase_name=ignored',
  ].join('\n');
  assert.deepEqual([...parseExampleNames(text)].sort(), ['DATABASE_URL', 'JWT_SECRET', 'SESSION_SECRET', 'SMTP_HOST']);
});

test('allowlist must be JSON with valid names and a reason for each entry', () => {
  assert.throws(() => parseAllowlist('{'), /not valid JSON/);
  assert.throws(() => parseAllowlist('{}'), /"entries" array/);
  assert.throws(() => parseAllowlist('{"entries":[{"name":"bad-name","reason":"x"}]}'), /invalid name/);
  assert.throws(() => parseAllowlist('{"entries":[{"name":"FOO"}]}'), /non-empty reason/);
  assert.throws(() => parseAllowlist('{"entries":[{"name":"FOO","reason":"  "}]}'), /non-empty reason/);
  assert.throws(
    () => parseAllowlist('{"entries":[{"name":"FOO","reason":"a"},{"name":"FOO","reason":"b"}]}'),
    /twice/,
  );
  const ok = parseAllowlist('{"entries":[{"name":"FOO","reason":"internal"}]}');
  assert.equal(ok.get('FOO'), 'internal');
});

function fixture(files, example, allowlist) {
  const root = mkdtempSync(join(tmpdir(), 'envcheck-'));
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
  }
  writeFileSync(join(root, '.env.example'), example);
  writeFileSync(join(root, 'allowlist.json'), JSON.stringify({ entries: allowlist }));
  return {
    root,
    run: () =>
      checkEnvExample({
        root,
        scanDirs: ['server', 'client', 'shared'],
        examplePath: join(root, '.env.example'),
        allowlistPath: join(root, 'allowlist.json'),
      }),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

test('fails on a name read in server or client code that the template lacks', () => {
  const fx = fixture(
    {
      'server/index.ts': 'const s = process.env.JWT_SECRET;\nconst p = process.env.PORT;\n',
      'client/src/App.tsx': 'const f = import.meta.env.VITE_FLAG;\n',
    },
    'PORT=3000\n',
    [],
  );
  try {
    const result = fx.run();
    assert.equal(result.read, 3);
    assert.deepEqual(
      [...result.missing].sort((a, b) => a.name.localeCompare(b.name)),
      [
        { name: 'JWT_SECRET', location: 'server/index.ts:1' },
        { name: 'VITE_FLAG', location: 'client/src/App.tsx:1' },
      ],
    );
    assert.deepEqual(result.stale, []);
  } finally {
    fx.cleanup();
  }
});

test('allowlisted names pass; stale allowlist entries fail', () => {
  const fx = fixture(
    {
      'server/index.ts': 'const t = process.env.TEST_ONLY_KEY;\nconst p = process.env.PORT;\n',
    },
    'PORT=3000\nDOCUMENTED=\n',
    [
      { name: 'TEST_ONLY_KEY', reason: 'test only' },
      { name: 'NOT_READ_ANYWHERE', reason: 'stale' },
      { name: 'PORT', reason: 'already documented' },
    ],
  );
  try {
    const result = fx.run();
    assert.deepEqual(result.missing, []);
    assert.deepEqual(result.allowlisted, ['TEST_ONLY_KEY']);
    assert.deepEqual(result.stale, [
      { name: 'NOT_READ_ANYWHERE', problem: 'not read in scanned code' },
      { name: 'PORT', problem: 'already in the template' },
    ]);
  } finally {
    fx.cleanup();
  }
});

test('test files, node_modules, dist and other folders are not scanned', () => {
  const fx = fixture(
    {
      'server/a.test.ts': 'process.env.ONLY_IN_TEST;\n',
      'server/b.spec.ts': 'process.env.ONLY_IN_SPEC;\n',
      'server/__tests__/c.ts': 'process.env.ONLY_IN_TESTS_DIR;\n',
      'server/node_modules/d/index.js': 'process.env.ONLY_IN_DEPS;\n',
      'server/dist/e.js': 'process.env.ONLY_IN_DIST;\n',
      'scripts/f.mjs': 'process.env.OUTSIDE_SCAN_DIRS;\n',
      'server/notes.md': 'process.env.NOT_A_SOURCE_FILE;\n',
      'server/real.ts': 'process.env.REAL_READ;\n',
    },
    '',
    [],
  );
  try {
    const result = fx.run();
    assert.deepEqual(
      result.missing.map((m) => m.name),
      ['REAL_READ'],
    );
  } finally {
    fx.cleanup();
  }
});

test('the repository allowlist is valid and has no stale entries', () => {
  const text = readFileSync(join(ROOT, 'scripts/env-example-allowlist.json'), 'utf8');
  const allowed = parseAllowlist(text);
  assert.ok(allowed.size > 0);
  const result = checkEnvExample();
  assert.deepEqual(result.stale, []);
  assert.deepEqual([...allowed.keys()].filter((n) => !result.allowlisted.includes(n)), []);
});

test('keeps the staging-required indirect booking secret documented', () => {
  const documented = parseExampleNames(readFileSync(join(ROOT, '.env.example'), 'utf8'));
  const acceptance = readFileSync(join(ROOT, 'docs/MVP_STAGING_ACCEPTANCE.md'), 'utf8');
  const secretBox = readFileSync(join(ROOT, 'server/modules/chatbot/secrets/secret-box.ts'), 'utf8');
  assert.ok(documented.has('JWT_SECRET'));
  assert.ok(documented.has('CREDENTIAL_ENCRYPTION_KEY'));
  assert.ok(documented.has('CHATBOT_SECRET_KEY'));
  assert.match(acceptance, /required CHATBOT_SECRET_KEY/);
  assert.match(secretBox, /SECRET_KEY_ENV\s*=\s*["']CHATBOT_SECRET_KEY["']/);
});

test('ignores mentions in comments and strings but scans template interpolations', () => {
  const source = [
    '// process.env.COMMENT_ONLY',
    '/* import.meta.env.VITE_BLOCK_COMMENT */',
    'const prose = "process.env.QUOTED_PROSE";',
    'const templated = `process.env.TEMPLATE_PROSE ${process.env.INSIDE_TEMPLATE}`;',
    'let shorthand = wrapper.process.env.NOT_GLOBAL;',
    'const x = process /* whitespace and comment */ . env . MULTILINE;',
    'process.env.WRITE_ONLY = "set by this module";',
  ].join('\n');
  assert.deepEqual(extractReadNames(source), [
    { name: 'INSIDE_TEMPLATE', line: 4 },
    { name: 'MULTILINE', line: 6 },
  ]);
});

test('reads static destructuring and optional access without counting dynamic keys', () => {
  const source = [
    'const { DATABASE_URL: url, "HTTP_PORT": port, [dynamic]: ignored, ...rest } = process.env;',
    'const { VITE_PUBLIC_ORIGIN, MODE } = import.meta.env;',
    'const x = process.env?.OPTIONAL_SETTING;',
    "const y = process.env[`STATIC_TEMPLATE_KEY`];",
    'const z = process.env[unknownKey];',
  ].join('\n');
  assert.deepEqual(names(source), ['DATABASE_URL', 'HTTP_PORT', 'VITE_PUBLIC_ORIGIN', 'OPTIONAL_SETTING', 'STATIC_TEMPLATE_KEY']);
});
