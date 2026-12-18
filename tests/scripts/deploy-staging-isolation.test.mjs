// Issue #473: DEPLOY_ENV=staging must never touch the production PM2 process, port or database.
// Unset DEPLOY_ENV keeps production behaviour (covered by deploy-script.test.mjs). These tests run the real
// scripts in scratch folders with npm, pm2, pg_dump and pg_restore replaced by recording stubs, so no
// package is installed, no database is touched and nothing is restarted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DEPLOY = new URL('../../deploy.sh', import.meta.url);
const START = new URL('../../start-production.sh', import.meta.url);
const [major, minor] = process.versions.node.split('.').map(Number);
const nodeIs22 = major === 22 && minor >= 13;
const skip = process.platform === 'win32' ? 'needs bash' : nodeIs22 ? false : 'deploy.sh requires Node 22.13+';

const PROD_DB = 'postgres://prod-user:prod-secret@db.prod.internal:5432/supercharged';
const STAGING_DB = 'postgres://stg-user:stg-secret@db.prod.internal:5432/supercharged_staging';

function stub(bin, name, body) {
  const path = join(bin, name);
  writeFileSync(path, `#!/bin/bash\necho "${name} $*" >> "$DEPLOY_TEST_LOG"\n${body}\n`);
  chmodSync(path, 0o755);
}

// Runs deploy.sh in a scratch folder. `env` is merged over a clean base; `envFile` is written as .env.
function deploy({ env = {}, envFile = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-stg-'));
  try {
    const app = join(dir, 'app');
    const bin = join(dir, 'bin');
    mkdirSync(join(app, 'scripts'), { recursive: true });
    mkdirSync(bin);
    copyFileSync(DEPLOY, join(app, 'deploy.sh'));
    writeFileSync(join(app, 'package-lock.json'), '{}');
    if (envFile !== null) writeFileSync(join(app, '.env'), envFile);
    writeFileSync(join(app, 'scripts', 'build-plugin-backend.js'), '');
    const log = join(dir, 'calls.log');
    writeFileSync(log, '');
    stub(bin, 'npm', `case "$1 $2" in
  "run db:migrate") echo "migrate-url $DATABASE_URL" >> "$DEPLOY_TEST_LOG" ;;
esac
exit 0`);
    // pm2 jlist reports no registration, so a staging deploy must start its own process.
    stub(bin, 'pm2', `case "$1" in
  jlist) echo '[]' ;;
  restart|start) exit 0 ;;
  *) exit 2 ;;
esac`);
    stub(bin, 'date', 'echo 20261218T000000Z');
    stub(bin, 'pg_dump', `for a in "$@"; do case "$a" in --file=*) echo dump > "\${a#--file=}" ;; esac; done; exit 0`);
    stub(bin, 'pg_restore', 'exit 0');
    const base = { PATH: `${bin}:${process.env.PATH}`, HOME: dir, DEPLOY_TEST_LOG: log, DEPLOY_BACKUP_DIR: join(dir, 'backups') };
    const result = spawnSync('bash', [join(app, 'deploy.sh')], { env: { ...base, ...env }, encoding: 'utf8' });
    const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean)
      .map((line) => line.replace(/(pg_dump .*?--file=)\S+/, '$1<backup>').replace(/(pg_restore (?:--list|--file=\/dev\/null)) \S+/, '$1 <backup>'));
    return { status: result.status, stderr: result.stderr, stdout: result.stdout, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const stagingEnv = (over = {}) => ({
  DEPLOY_ENV: 'staging',
  STAGING_PM2_NAME: 'agentlabs-staging',
  STAGING_PORT: '5050',
  STAGING_DATABASE_URL: STAGING_DB,
  PRODUCTION_DATABASE_URL: PROD_DB,
  ...over,
});

const refusedBeforeAnyChange = (r) => {
  assert.notEqual(r.status, 0, r.stdout);
  assert.deepEqual(r.calls, [], `nothing may run: ${r.calls.join('\n')}`);
};

test('staging: refuses when a required variable is missing, with no install, backup, migration or restart', { skip }, () => {
  for (const drop of ['STAGING_PM2_NAME', 'STAGING_PORT', 'STAGING_DATABASE_URL']) {
    const env = stagingEnv();
    delete env[drop];
    const r = deploy({ env });
    refusedBeforeAnyChange(r);
    assert.match(r.stderr, /needs STAGING_PM2_NAME, STAGING_PORT and STAGING_DATABASE_URL/, drop);
  }
});

test('staging: refuses the production PM2 name agentlabs', { skip }, () => {
  const r = deploy({ env: stagingEnv({ STAGING_PM2_NAME: 'agentlabs' }) });
  refusedBeforeAnyChange(r);
  assert.match(r.stderr, /must not be the production PM2 name/);
});

test('staging: refuses the production port 5000', { skip }, () => {
  const r = deploy({ env: stagingEnv({ STAGING_PORT: '5000' }) });
  refusedBeforeAnyChange(r);
  assert.match(r.stderr, /must not be the production port/);
});

test('staging: refuses a non-numeric port or an unsafe PM2 name', { skip }, () => {
  refusedBeforeAnyChange(deploy({ env: stagingEnv({ STAGING_PORT: '50;50' }) }));
  refusedBeforeAnyChange(deploy({ env: stagingEnv({ STAGING_PM2_NAME: 'stg name' }) }));
});

test('staging: refuses when the staging database is the production database', { skip }, () => {
  const sameURL = deploy({ env: stagingEnv({ STAGING_DATABASE_URL: PROD_DB }) });
  refusedBeforeAnyChange(sameURL);
  assert.match(sameURL.stderr, /points at the production database/);

  // Same host, port and database name with a different user or password is still the production database.
  const otherCreds = deploy({ env: stagingEnv({ STAGING_DATABASE_URL: 'postgres://other:pw@DB.prod.internal:5432/supercharged' }) });
  refusedBeforeAnyChange(otherCreds);
  assert.match(otherCreds.stderr, /points at the production database/);
});

test('staging: refuses when PRODUCTION_DATABASE_URL is missing, so the comparison cannot be made', { skip }, () => {
  const env = stagingEnv();
  delete env.PRODUCTION_DATABASE_URL;
  const r = deploy({ env });
  refusedBeforeAnyChange(r);
  assert.match(r.stderr, /needs PRODUCTION_DATABASE_URL/);
});

test('staging: refuses an unknown DEPLOY_ENV value', { skip }, () => {
  const r = deploy({ env: { DEPLOY_ENV: 'stagging' } });
  refusedBeforeAnyChange(r);
  assert.match(r.stderr, /DEPLOY_ENV must be 'production'/);
});

test('staging: migrates only the staging database and restarts only the staging PM2 name, ignoring production .env and DATABASE_URL', { skip }, () => {
  const r = deploy({
    env: stagingEnv({ DATABASE_URL: PROD_DB }),
    envFile: `DATABASE_URL=${PROD_DB}\n`,
  });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.calls.includes(`migrate-url ${STAGING_DB}`), r.calls.join('\n'));
  assert.ok(!r.calls.some((c) => c.includes(PROD_DB)), 'production URL must not reach any command');
  assert.ok(!r.calls.some((c) => /pm2 (restart|start) agentlabs\b/.test(c)), r.calls.join('\n'));
  assert.ok(r.calls.includes('pm2 start npm --name agentlabs-staging -- run start'), r.calls.join('\n'));
});

test('staging: the staging database URL is what the migration runner receives', { skip }, () => {
  const r = deploy({ env: stagingEnv({ DATABASE_URL: PROD_DB }), envFile: `DATABASE_URL=${PROD_DB}\n` });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!r.calls.some((c) => c.includes('prod-secret')), 'production credentials must not reach any command');
});

test('start-production.sh: staging needs its own folder and port, and refuses production values', { skip: process.platform === 'win32' ? 'needs bash' : false }, () => {
  const run = (env) => spawnSync('bash', [START.pathname], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  const missing = run({ DEPLOY_ENV: 'staging', STAGING_PORT: '5050' });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /needs STAGING_APP_DIR and STAGING_PORT/);
  const prodDir = run({ DEPLOY_ENV: 'staging', STAGING_APP_DIR: '/home/admin/apps/desk', STAGING_PORT: '5050' });
  assert.notEqual(prodDir.status, 0);
  assert.match(prodDir.stderr, /must not be the production folder/);
  const prodPort = run({ DEPLOY_ENV: 'staging', STAGING_APP_DIR: '/tmp/stg-app-does-not-exist', STAGING_PORT: '5000' });
  assert.notEqual(prodPort.status, 0);
  assert.match(prodPort.stderr, /must not be the production port/);
});
