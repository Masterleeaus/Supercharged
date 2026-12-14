// PostgreSQL integration coverage for the canonical company registry (#471/#629).
// Requires TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL).
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const SKIP = enabled ? false : 'set TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL)';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

test('company registry backfills existing IDs, enforces FKs and isolates company rows', { skip: SKIP }, async () => {
  const scratch = await createScratchDatabase();
  const client = new pg.Client({ connectionString: scratch.url });
  await client.connect();
  try {
    await ensureRestrictedRole(client);
    await client.query(`CREATE TABLE users (
      id varchar PRIMARY KEY,
      company_id uuid,
      company text,
      email text NOT NULL
    )`);
    await client.query(`INSERT INTO users (id, company_id, company, email) VALUES
      ('u-a', $1, 'Alpha Services', 'a@example.test'),
      ('u-b', $2, NULL, 'b@example.test')`, [A, B]);
    await client.query(`CREATE TABLE user_company_memberships (
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      company_id uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, company_id)
    )`);
    await client.query('INSERT INTO user_company_memberships (user_id, company_id) VALUES ($1, $2), ($3, $4)', ['u-a', A, 'u-b', B]);

    await client.query(readMigration('0041_company_invitations'));
    await client.query(`INSERT INTO company_invitations (company_id, email, role, token_hash, expires_at)
      VALUES ($1, 'invite-a@example.test', 'member', 'hash-a', now() + interval '1 day'),
             ($2, 'invite-b@example.test', 'member', 'hash-b', now() + interval '1 day')`, [A, B]);
    await client.query(`INSERT INTO company_role_changes (company_id, target_user_id, actor_user_id, old_role, new_role)
      VALUES ($1, 'u-a', 'admin', 'member', 'owner'), ($2, 'u-b', 'admin', 'member', 'owner')`, [A, B]);

    await client.query(readMigration('0041a_company_registry'));
    await client.query(readMigration('0041a_company_registry'));

    const companies = await client.query('SELECT id::text, name FROM companies ORDER BY id');
    assert.equal(companies.rows.length, 2);
    assert.equal(companies.rows.find(row => row.id === A).name, 'Alpha Services');
    assert.equal(companies.rows.find(row => row.id === B).name, 'Company 22222222');

    for (const sql of [
      'INSERT INTO user_company_memberships (user_id, company_id) VALUES (\'u-a\', $1)',
      'INSERT INTO company_invitations (company_id, email, role, token_hash, expires_at) VALUES ($1, \'bad@example.test\', \'member\', \'bad-hash\', now() + interval \'1 day\')',
      'INSERT INTO company_role_changes (company_id, target_user_id, actor_user_id, old_role, new_role) VALUES ($1, \'u-a\', \'admin\', \'member\', \'owner\')',
    ]) {
      await assert.rejects(client.query(sql, [UNKNOWN]), /foreign key/i);
    }

    await client.query('BEGIN');
    await client.query('SET ROLE desk_app');
    await client.query("SELECT set_config('app.company_id', $1, true)", [A]);
    const scopedCompanies = await client.query('SELECT id::text FROM companies ORDER BY id');
    const scopedInvites = await client.query('SELECT company_id::text FROM company_invitations ORDER BY company_id');
    const scopedRoleChanges = await client.query('SELECT company_id::text FROM company_role_changes ORDER BY company_id');
    assert.deepEqual(scopedCompanies.rows.map(row => row.id), [A]);
    assert.deepEqual(scopedInvites.rows.map(row => row.company_id), [A]);
    assert.deepEqual(scopedRoleChanges.rows.map(row => row.company_id), [A]);
    await client.query('ROLLBACK');

    await client.query(readMigration('0041a_company_registry', 'down'));
    const retained = await client.query('SELECT count(*)::int AS count FROM companies');
    assert.equal(retained.rows[0].count, 2, 'rollback retains company identity records');
  } finally {
    await client.end();
    await scratch.drop();
  }
});
