// PostgreSQL integration coverage for company membership backfill and registry (#471/#629).
// Requires TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL).
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const SKIP = enabled ? false : 'set TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL)';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

test('company registry migration backfills, is idempotent, enforces membership FK and RLS', { skip: SKIP }, async () => {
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
    await client.query(readMigration('0040_backfill_user_company_memberships'));
    await client.query(readMigration('0040_backfill_user_company_memberships'));

    const memberships = await client.query('SELECT user_id, company_id::text FROM user_company_memberships ORDER BY user_id');
    assert.deepEqual(memberships.rows.map(row => [row.user_id, row.company_id]), [['u-a', A], ['u-b', B]]);
    const companies = await client.query('SELECT id::text, name FROM companies ORDER BY id');
    assert.equal(companies.rows.length, 2);
    assert.equal(companies.rows.find(row => row.id === A).name, 'Alpha Services');
    assert.equal(companies.rows.find(row => row.id === B).name, 'Company 22222222');

    await assert.rejects(
      client.query('INSERT INTO user_company_memberships (user_id, company_id) VALUES (\'u-a\', $1)', [UNKNOWN]),
      /foreign key/i,
    );

    await client.query('BEGIN');
    await client.query('SET ROLE desk_app');
    await client.query("SELECT set_config('app.company_id', $1, true)", [A]);
    const scoped = await client.query('SELECT id::text FROM companies ORDER BY id');
    assert.deepEqual(scoped.rows.map(row => row.id), [A]);
    await client.query('ROLLBACK');

    await client.query(readMigration('0040_backfill_user_company_memberships', 'down'));
    const retained = await client.query('SELECT count(*)::int AS count FROM companies');
    assert.equal(retained.rows[0].count, 2, 'rollback retains canonical company identity records');
  } finally {
    await client.end();
    await scratch.drop();
  }
});
