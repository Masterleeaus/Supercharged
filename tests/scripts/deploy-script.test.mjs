// Issue #702: deploy.sh installs exactly the locked packages, backs up the database, applies the migrations
// and restarts the app only when every step before it succeeded. These tests run the real script in a
// scratch folder with npm, pm2, pg_dump and pg_restore replaced by stubs that record their calls, so no
// package is installed, no database is touched and nothing is restarted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = new URL('../../deploy.sh', import.meta.url);
const [major, minor] = process.versions.node.split('.').map(Number);
const nodeIs22 = major === 22 && minor >= 13;
const skip = process.platform === 'win32' ? 'needs bash' : nodeIs22 ? false : 'deploy.sh requires Node 22.13+';

function stub(bin, name, body) {
  const path = join(bin, name);
  writeFileSync(path, `#!/bin/bash\necho "${name} $*" >> "$DEPLOY_TEST_LOG"\n${body}\n`);
  chmodSync(path, 0o755);
}

function run({ lockfile = true, databaseUrl = 'postgres://deploy-test/none', envFile = null, fail = {}, repeat = 1, pm2Count = 1, pm2Name = 'agentlabs', extraEnv = {}, backupFolder = 'supercharged-backups' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-sh-'));
  try {
    const app = join(dir, 'app');
    const bin = join(dir, 'bin');
    mkdirSync(join(app, 'scripts'), { recursive: true });
    mkdirSync(bin);
    copyFileSync(SCRIPT, join(app, 'deploy.sh'));
    if (lockfile) writeFileSync(join(app, 'package-lock.json'), '{}');
    if (envFile !== null) writeFileSync(join(app, '.env'), envFile);
    writeFileSync(join(app, 'scripts', 'build-plugin-backend.js'),
      `require('fs').appendFileSync(process.env.DEPLOY_TEST_LOG, 'plugin-backend\\n');`);
    const log = join(dir, 'calls.log');
    writeFileSync(log, '');
    const failIf = (key) => (fail[key] ? 'exit 1' : 'exit 0');
    stub(bin, 'npm', `case "$1 $2" in
  "ci "*) ${failIf('ci')} ;;
  "run build") ${failIf('build')} ;;
  "run db:migrate") echo "migrate-url $DATABASE_URL" >> "$DEPLOY_TEST_LOG"; ${failIf('migrate')} ;;
esac
exit 0`);
    stub(bin, 'pm2', `case "$1" in
  jlist)
    ${fail.pm2Registry ? 'exit 1' : ''}
    ${fail.pm2PostRegistry ? `if [ "$(grep -c '^pm2 jlist$' "$DEPLOY_TEST_LOG")" -gt 1 ]; then exit 1; fi` : ''}
    ${fail.pm2Malformed ? "echo invalid-json; exit 0" : ''}
    echo '${JSON.stringify(Array.from({length:pm2Count},()=>({name:pm2Name})))}' ;;
  restart) ${failIf('restart')} ;;
  start) ${failIf('start')} ;;
  *) exit 2 ;;
esac`);
    writeFileSync(join(bin, 'date'), '#!/bin/bash\necho 20261214T173800Z\n', { mode: 0o755 });
    stub(bin, 'pg_dump', `${fail.dump ? 'exit 1' : ''}
for a in "$@"; do case "$a" in --file=*) f="\${a#--file=}"; echo dump > "$f" ;; esac; done
exit 0`);
    stub(bin, 'pg_restore', `case "$1" in
  --list) ${failIf('restore')} ;;
  --file=/dev/null) ${failIf('payload')} ;;
  *) exit 2 ;;
esac`);
    const env = { PATH: `${bin}:${process.env.PATH}`, HOME: dir, DEPLOY_TEST_LOG: log, ...extraEnv };
    if (databaseUrl) env.DATABASE_URL = databaseUrl;
    let result;
    for (let i = 0; i < repeat; i++) {
      result = spawnSync('bash', [join(app, 'deploy.sh')], { env, encoding: 'utf8' });
      if (result.status !== 0) break;
    }
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean)
      .map((line) => line.replace(/^(pg_dump .*?--file=)\S+/, '$1<backup>').replace(/(pg_restore (?:--list|--file=\/dev\/null)) \S+/, '$1 <backup>'));
    const backupDir = join(dir, backupFolder);
    const backups = existsSync(backupDir) ? 'yes' : 'no';
    const files = backups === 'yes' ? readdirSync(backupDir).map(name => ({ name, mode: statSync(join(backupDir, name)).mode & 0o777 })) : [];
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls, backups, files, productionBackups: existsSync(join(dir, 'supercharged-backups')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('deploy.sh: npm ci, build, backup, migrate, then restart, in that order', { skip }, () => {
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.calls, [
    'npm ci',
    'npm run build',
    'plugin-backend',
    'pm2 jlist',
    'pg_dump --format=custom --no-owner --file=<backup> --dbname=postgres://deploy-test/none',
    'pg_restore --list <backup>',
    'pg_restore --file=/dev/null <backup>',
    'npm run db:migrate',
    'migrate-url postgres://deploy-test/none',
    'pm2 jlist',
    'pm2 restart agentlabs',
  ]);
});

test('deploy.sh: a failed migration stops the deploy before the restart', { skip }, () => {
  const r = run({ fail: { migrate: true } });
  assert.notEqual(r.status, 0);
  assert.ok(!r.calls.some((c) => /^pm2 (restart|start)/.test(c)), r.calls.join('\n'));
  assert.match(r.stderr, /a migration failed/);
  assert.match(r.stderr, /Earlier migrations may have committed/);
  assert.equal(r.files.length, 1, 'retain the decoded pre-migration backup');
});

test('deploy.sh: a failed or unreadable backup stops the deploy before any migration', { skip }, () => {
  for (const fail of [{ dump: true }, { restore: true }, { payload: true }]) {
    const r = run({ fail });
    assert.notEqual(r.status, 0, JSON.stringify(fail));
    assert.deepEqual(r.files, [], 'failed archive must not be published');
    assert.ok(!r.calls.some((c) => c.includes('db:migrate') || /^pm2 (restart|start)/.test(c)), r.calls.join('\n'));
  }
});

test('deploy.sh: npm ci failing (lockfile out of sync) or a failed build stops before the database is touched', { skip }, () => {
  for (const fail of [{ ci: true }, { build: true }]) {
    const r = run({ fail });
    assert.notEqual(r.status, 0, JSON.stringify(fail));
    assert.ok(!r.calls.some((c) => c.startsWith('pg_dump') || c.includes('db:migrate') || c.startsWith('pm2')), r.calls.join('\n'));
  }
  assert.match(run({ fail: { ci: true } }).stderr, /don't run npm install on the server/);
});

test('deploy.sh: no lockfile, no install', { skip }, () => {
  const r = run({ lockfile: false });
  assert.notEqual(r.status, 0);
  assert.deepEqual(r.calls, []);
  assert.match(r.stderr, /package-lock\.json is missing/);
});

test('deploy.sh: DATABASE_URL is read from .env when the environment has none, and its absence stops the deploy', { skip }, () => {
  const fromFile = run({ databaseUrl: null, envFile: '# comment\nOTHER=1\nDATABASE_URL="postgres://from-env-file/db"\n' });
  assert.equal(fromFile.status, 0, fromFile.stderr);
  assert.ok(fromFile.calls.includes('migrate-url postgres://from-env-file/db'), fromFile.calls.join('\n'));

  const none = run({ databaseUrl: null });
  assert.notEqual(none.status, 0);
  assert.ok(!none.calls.some((c) => c.startsWith('pg_dump') || c.includes('db:migrate') || c.startsWith('pm2')));
  assert.match(none.stderr, /DATABASE_URL is not set/);
});

test('deploy.sh never runs npm install and never pulls code', () => {
  const source = readFileSync(SCRIPT, 'utf8');
  const code = source.split('\n').filter((l) => !l.trim().startsWith('#') && !l.includes('echo')).join('\n');
  assert.doesNotMatch(code, /npm install\b/);
  assert.doesNotMatch(code, /git (pull|fetch|reset)/);
  assert.match(source, /^set -euo pipefail$/m);
});

test('deploy.sh: same-second attempts keep distinct private backup files', { skip }, () => {
  const r = run({ repeat: 2 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.files.length, 2);
  for (const file of r.files) {
    assert.match(file.name, /^pre-deploy-20261214T173800Z-[A-Za-z0-9]{6}\.dump$/);
    assert.equal(file.mode, 0o600);
  }
  assert.equal(r.calls.filter(c => c === 'pm2 restart agentlabs').length, 2);
});


test('deploy.sh: failed or ambiguous PM2 inspection stops before backup or migration', { skip }, () => {
  for (const options of [{fail:{pm2Registry:true}}, {fail:{pm2Malformed:true}}, {pm2Count:2}]) {
    const r = run(options);
    assert.notEqual(r.status,0);
    assert.match(r.stderr,/cannot verify a unique PM2/);
    assert.ok(!r.calls.some(c => c.startsWith('pg_dump') || c.includes('db:migrate') || /^pm2 (start|restart)/.test(c)));
  }
});

test('deploy.sh: a failed restart never attempts a second start and retains backup', { skip }, () => {
  const r = run({fail:{restart:true}});
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/No fallback start attempted/);
  assert.equal(r.files.length,1);
  assert.equal(r.calls.filter(c => c === 'pm2 restart agentlabs').length,1);
  assert.ok(!r.calls.some(c => c.startsWith('pm2 start')));
});

test('deploy.sh: a confirmed absent app starts once; initial start failure remains failure', { skip }, () => {
  const r = run({pm2Count:0});
  assert.equal(r.status,0,r.stderr);
  assert.equal(r.calls.filter(c => c === 'pm2 start npm --name agentlabs -- run start').length,1);
  assert.ok(!r.calls.some(c => c.startsWith('pm2 restart')));
  const failed = run({pm2Count:0,fail:{start:true}});
  assert.notEqual(failed.status,0);
  assert.match(failed.stderr,/initial start failed/);
  assert.equal(failed.files.length,1);
});


test('deploy.sh: post-migration PM2 inspection failure retains backup and refuses restart or start', { skip }, () => {
  const r = run({fail:{pm2PostRegistry:true}});
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/cannot verify PM2 registration after migration/);
  assert.equal(r.files.length,1);
  assert.ok(r.calls.includes('npm run db:migrate'));
  assert.ok(!r.calls.some(c => /^pm2 (start|restart)/.test(c)));
});

// Issue #473: staging runs on the production server as its own PM2 app, port and backup folder.
test('deploy.sh: a named staging app restarts only that app and keeps its own backup folder', { skip }, () => {
  const r = run({ pm2Name: 'titanzero-staging', extraEnv: { DEPLOY_PM2_NAME: 'titanzero-staging', PORT: '5100' }, backupFolder: 'supercharged-backups-titanzero-staging' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.calls.at(-1), 'pm2 restart titanzero-staging');
  assert.ok(!r.calls.some((c) => c.includes('agentlabs')), r.calls.join('\n'));
  assert.equal(r.files.length, 1, 'backup written to the staging folder');
  assert.equal(r.productionBackups, false, 'production backup folder untouched');
  assert.match(r.stdout, /PM2 app "titanzero-staging" \(app listens on port 5100\)/);
});

test('deploy.sh: a named app whose registration is absent starts once under that name', { skip }, () => {
  const r = run({ pm2Count: 0, extraEnv: { DEPLOY_PM2_NAME: 'titanzero-staging', PORT: '5100' }, backupFolder: 'supercharged-backups-titanzero-staging' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.calls.at(-1), 'pm2 start npm --name titanzero-staging -- run start');
});

test('deploy.sh: a named app reads PORT from .env', { skip }, () => {
  const r = run({ pm2Name: 'titanzero-staging', envFile: 'PORT=5100\n', extraEnv: { DEPLOY_PM2_NAME: 'titanzero-staging' }, backupFolder: 'supercharged-backups-titanzero-staging' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.calls.at(-1), 'pm2 restart titanzero-staging');
});

test("deploy.sh: a named app without its own port stops before anything is installed", { skip }, () => {
  for (const port of [undefined, '5000', 'abc', '']) {
    const extraEnv = { DEPLOY_PM2_NAME: 'titanzero-staging' };
    if (port !== undefined) extraEnv.PORT = port;
    const r = run({ extraEnv });
    assert.notEqual(r.status, 0, String(port));
    assert.deepEqual(r.calls, [], `port ${port}: ${r.calls.join(', ')}`);
    assert.match(r.stderr, /needs PORT/);
  }
});

test('deploy.sh: an unsafe PM2 name stops before anything is installed', { skip }, () => {
  for (const name of ['-staging', 'a b', 'x;rm', 'a/b', 'x'.repeat(65)]) {
    const r = run({ extraEnv: { DEPLOY_PM2_NAME: name, PORT: '5100' } });
    assert.notEqual(r.status, 0, name);
    assert.deepEqual(r.calls, [], name);
    assert.match(r.stderr, /DEPLOY_PM2_NAME may only use/);
  }
});

test('deploy.sh: production defaults are unchanged when DEPLOY_PM2_NAME is unset, whatever PORT says', { skip }, () => {
  const r = run({ extraEnv: { PORT: '5000' } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.calls.at(-1), 'pm2 restart agentlabs');
  assert.equal(r.files.length, 1);
});
