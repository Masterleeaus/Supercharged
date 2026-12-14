// Licence: original TitanZero test code. No Mastra or VoltAgent source is copied.
// Issue #471 phase 4: two-step login storage against real PostgreSQL (CI job tenant-postgres).
// Uses the same store functions the routes use: codes and challenges cannot be reused, and setup,
// backup-code replacement and turning off are all-or-nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createScratchDatabase, enabled, readMigration } from './support/tenancy-migration-chain.mjs';
import {
  confirmSetup, createChallenge, disableTwoStep, finishChallenge, getTwoStep, recordUsedStep,
  remainingBackupCodes, replaceBackupCodes, startSetup, takeChallengeAttempt, useBackupCode,
} from '../../server/routes/two-step-store.ts';

const SKIP = enabled ? false : 'set TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL)';

async function withSchema(fn) {
  const scratch = await createScratchDatabase();
  const client = new pg.Client({ connectionString: scratch.url });
  await client.connect();
  try {
    await client.query(`CREATE TABLE users (id varchar PRIMARY KEY, email text NOT NULL)`);
    await client.query(`INSERT INTO users VALUES ('u1', 'one@example.test'), ('u2', 'two@example.test')`);
    await client.query(readMigration('0042_user_two_step'));
    await client.query(readMigration('0042_user_two_step'));
    await fn(client, scratch);
  } finally {
    await client.end();
    await scratch.drop();
  }
}

test('setup: pending until confirmed, then a new setup is refused', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    assert.equal(await getTwoStep(client, 'u1'), null);
    assert.equal(await startSetup(client, 'u1', 'v1:enc-a'), 'started');
    assert.equal(await startSetup(client, 'u1', 'v1:enc-b'), 'started', 'a pending setup can be restarted');
    assert.deepEqual(await getTwoStep(client, 'u1'), { enabled: false, secretEncrypted: 'v1:enc-b', lastUsedStep: null });
    assert.equal(await recordUsedStep(client, 'u1', 100), false, 'no codes count before setup is confirmed');

    assert.equal(await confirmSetup(client, 'u1', 100, ['h1', 'h2', 'h3']), 'enabled');
    assert.equal(await confirmSetup(client, 'u1', 101, ['h9']), 'not_pending');
    assert.equal(await startSetup(client, 'u1', 'v1:enc-c'), 'already_enabled');
    assert.deepEqual(await getTwoStep(client, 'u1'), { enabled: true, secretEncrypted: 'v1:enc-b', lastUsedStep: 100 });
    assert.equal(await remainingBackupCodes(client, 'u1'), 3);
  });
});

test('codes: a step is used once and older steps are refused', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    await startSetup(client, 'u1', 'v1:enc');
    await confirmSetup(client, 'u1', 100, []);
    assert.equal(await recordUsedStep(client, 'u1', 100), false, 'the setup code cannot be reused');
    assert.equal(await recordUsedStep(client, 'u1', 101), true);
    assert.equal(await recordUsedStep(client, 'u1', 101), false);
    assert.equal(await recordUsedStep(client, 'u1', 99), false);
  });
});

test('two connections racing with the same code or backup code: only one wins', { skip: SKIP }, async () => {
  await withSchema(async (client, scratch) => {
    await startSetup(client, 'u1', 'v1:enc');
    await confirmSetup(client, 'u1', 100, ['h1']);
    const other = new pg.Client({ connectionString: scratch.url });
    await other.connect();
    try {
      const steps = await Promise.all([recordUsedStep(client, 'u1', 101), recordUsedStep(other, 'u1', 101)]);
      assert.deepEqual(steps.sort(), [false, true]);
      const codes = await Promise.all([useBackupCode(client, 'u1', 'h1'), useBackupCode(other, 'u1', 'h1')]);
      assert.deepEqual(codes.sort(), [false, true]);
    } finally {
      await other.end();
    }
  });
});

test('backup codes: single use, replaced together', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    await startSetup(client, 'u1', 'v1:enc');
    await confirmSetup(client, 'u1', 100, ['h1', 'h2']);
    assert.equal(await useBackupCode(client, 'u1', 'h1'), true);
    assert.equal(await useBackupCode(client, 'u1', 'h1'), false);
    assert.equal(await useBackupCode(client, 'u2', 'h2'), false, 'codes belong to one account');
    assert.equal(await remainingBackupCodes(client, 'u1'), 1);
    assert.equal(await replaceBackupCodes(client, 'u1', ['n1', 'n2', 'n3']), 'replaced');
    assert.equal(await useBackupCode(client, 'u1', 'h2'), false, 'old codes stop working');
    assert.equal(await remainingBackupCodes(client, 'u1'), 3);
    assert.equal(await replaceBackupCodes(client, 'u2', ['x']), 'not_enabled');
  });
});

test('challenges: five tries, expiry, single use, purpose kept', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    const later = new Date(Date.now() + 5 * 60 * 1000);
    await createChallenge(client, { userId: 'u1', tokenHash: 'c1', purpose: 'verify', expiresAt: later });
    for (let i = 0; i < 5; i++) assert.equal((await takeChallengeAttempt(client, 'c1'))?.purpose, 'verify', `try ${i + 1}`);
    assert.equal(await takeChallengeAttempt(client, 'c1'), null, 'the sixth try is refused');

    await createChallenge(client, { userId: 'u1', tokenHash: 'c2', purpose: 'enrol', expiresAt: new Date(Date.now() - 1000) });
    assert.equal(await takeChallengeAttempt(client, 'c2'), null, 'expired');

    await createChallenge(client, { userId: 'u2', tokenHash: 'c3', purpose: 'enrol', expiresAt: later });
    const attempt = await takeChallengeAttempt(client, 'c3');
    assert.deepEqual({ userId: attempt.userId, purpose: attempt.purpose }, { userId: 'u2', purpose: 'enrol' });
    assert.equal(await finishChallenge(client, attempt.id), true);
    assert.equal(await finishChallenge(client, attempt.id), false, 'used once');
    assert.equal(await takeChallengeAttempt(client, 'c3'), null);
    assert.equal(await takeChallengeAttempt(client, 'unknown'), null);
  });
});

test('turning off removes the secret, codes and open challenges; deleting a user cascades', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    await startSetup(client, 'u1', 'v1:enc');
    await confirmSetup(client, 'u1', 100, ['h1']);
    await createChallenge(client, { userId: 'u1', tokenHash: 'c1', purpose: 'verify', expiresAt: new Date(Date.now() + 60000) });
    await disableTwoStep(client, 'u1');
    assert.equal(await getTwoStep(client, 'u1'), null);
    assert.equal(await remainingBackupCodes(client, 'u1'), 0);
    assert.equal(await takeChallengeAttempt(client, 'c1'), null);

    await startSetup(client, 'u2', 'v1:enc');
    await confirmSetup(client, 'u2', 5, ['h2']);
    await client.query(`DELETE FROM users WHERE id = 'u2'`);
    assert.equal(await getTwoStep(client, 'u2'), null);
    assert.equal((await client.query(`SELECT count(*)::int AS n FROM user_two_step_backup_codes`)).rows[0].n, 0);
  });
});

test('down migration removes the two-step tables', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    await client.query(readMigration('0042_user_two_step', 'down'));
    const { rows } = await client.query(
      `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name IN ('user_two_step', 'user_two_step_backup_codes', 'two_step_challenges')`);
    assert.equal(rows[0].n, 0);
  });
});
