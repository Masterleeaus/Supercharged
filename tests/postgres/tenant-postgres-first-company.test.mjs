// Issue #697, against real PostgreSQL on a scratch database (CI job tenant-postgres):
// - a new sign-up gets their own company as owner, with an audit record and users.company_id set;
// - a second sign-up gets a separate company, and under the restricted desk_app role each company sees
//   only itself;
// - two requests for the same user at the same moment create one company;
// - an open invitation means no company of their own until it is accepted or ends.
// It uses the same store function the routes use.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';
import { createFirstCompany } from '../../server/routes/first-company-store.ts';

const SKIP = enabled ? false : 'set TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL)';

async function withSchema(fn) {
  const scratch = await createScratchDatabase();
  const client = new pg.Client({ connectionString: scratch.url });
  await client.connect();
  try {
    await ensureRestrictedRole(client);
    // The columns of users and audit_logs that this flow reads and writes, as the base schema and 0055 define them.
    await client.query(`CREATE TABLE users (
      id varchar PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE, company text, company_id uuid)`);
    await client.query(`CREATE TABLE audit_logs (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(), action text NOT NULL, user_id varchar, target_user_id varchar,
      resource_type text, resource_id varchar, ip_address text, user_agent text, metadata jsonb,
      severity text NOT NULL DEFAULT 'info', created_at timestamp NOT NULL DEFAULT now(), company_id uuid)`);
    await client.query(`INSERT INTO users (id, name, email) VALUES
      ('u1', 'Sam Lee', 'sam@example.test'), ('u2', 'Ana Ruiz', 'ana@example.test'), ('u3', 'Invited Person', 'invited@example.test')`);
    await client.query(readMigration('0017_user_company_memberships'));
    await client.query(readMigration('0041_company_invitations'));
    await client.query(readMigration('0041a_company_registry'));
    await fn(client, scratch);
  } finally {
    await client.end();
    await scratch.drop();
  }
}

test('PostgreSQL first company: each sign-up gets a separate company as owner, and neither sees the other', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    const one = await createFirstCompany(client, { userId: 'u1', companyName: 'Lee Pools' });
    const two = await createFirstCompany(client, { userId: 'u2' });
    assert.equal(one.status, 'created');
    assert.equal(two.status, 'created');
    assert.notEqual(one.companyId, two.companyId);

    const names = await client.query('SELECT id::text AS id, name FROM companies ORDER BY name');
    assert.deepEqual(names.rows, [
      { id: two.companyId, name: "Ana Ruiz's company" },
      { id: one.companyId, name: 'Lee Pools' },
    ].sort((a, b) => a.name.localeCompare(b.name)));

    const members = await client.query(
      'SELECT user_id, company_id::text AS company_id, role FROM user_company_memberships ORDER BY user_id');
    assert.deepEqual(members.rows, [
      { user_id: 'u1', company_id: one.companyId, role: 'owner' },
      { user_id: 'u2', company_id: two.companyId, role: 'owner' },
    ]);
    const lastUsed = await client.query('SELECT id, company_id::text AS company_id FROM users WHERE id IN ($1, $2) ORDER BY id', ['u1', 'u2']);
    assert.deepEqual(lastUsed.rows, [{ id: 'u1', company_id: one.companyId }, { id: 'u2', company_id: two.companyId }]);

    const audit = await client.query(
      "SELECT user_id, resource_id, company_id::text AS company_id FROM audit_logs WHERE action = 'company.created' ORDER BY user_id");
    assert.deepEqual(audit.rows, [
      { user_id: 'u1', resource_id: one.companyId, company_id: one.companyId },
      { user_id: 'u2', resource_id: two.companyId, company_id: two.companyId },
    ]);

    // The restricted role the app switches into sees only the active company.
    await client.query('BEGIN');
    try {
      await client.query('SET LOCAL ROLE desk_app');
      await client.query("SELECT set_config('app.company_id', $1, true)", [one.companyId]);
      const seen = await client.query('SELECT id::text AS id FROM companies');
      assert.deepEqual(seen.rows, [{ id: one.companyId }]);
      await client.query("SELECT set_config('app.company_id', $1, true)", [two.companyId]);
      const seenTwo = await client.query('SELECT id::text AS id FROM companies');
      assert.deepEqual(seenTwo.rows, [{ id: two.companyId }]);
    } finally {
      await client.query('ROLLBACK');
    }
  });
});

test('PostgreSQL first company: a retry, or two requests at once, leave exactly one company', { skip: SKIP }, async () => {
  await withSchema(async (client, scratch) => {
    const a = new pg.Client({ connectionString: scratch.url });
    const b = new pg.Client({ connectionString: scratch.url });
    await a.connect();
    await b.connect();
    try {
      const results = await Promise.all([
        createFirstCompany(a, { userId: 'u1' }),
        createFirstCompany(b, { userId: 'u1' }),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), ['created', 'existing']);
      assert.equal(results[0].companyId, results[1].companyId);
      const again = await createFirstCompany(client, { userId: 'u1' });
      assert.deepEqual(again, { status: 'existing', companyId: results[0].companyId });
      const counts = await client.query(`SELECT
        (SELECT count(*)::int FROM companies) AS companies,
        (SELECT count(*)::int FROM user_company_memberships WHERE user_id = 'u1') AS memberships,
        (SELECT count(*)::int FROM audit_logs WHERE action = 'company.created') AS audits`);
      assert.deepEqual(counts.rows[0], { companies: 1, memberships: 1, audits: 1 });
    } finally {
      await a.end();
      await b.end();
    }
  });
});

test('PostgreSQL first company: an open invitation waits to be accepted; once it ends, the company is created', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    const inviter = await createFirstCompany(client, { userId: 'u1' });
    const { rows } = await client.query(
      `INSERT INTO company_invitations (company_id, email, role, token_hash, expires_at)
       VALUES ($1::uuid, 'invited@example.test', 'member', 'hash', now() + interval '1 day') RETURNING id`,
      [inviter.companyId],
    );
    assert.deepEqual(await createFirstCompany(client, { userId: 'u3' }), { status: 'invited' });
    assert.equal((await client.query("SELECT count(*)::int AS n FROM user_company_memberships WHERE user_id = 'u3'")).rows[0].n, 0);

    await client.query('UPDATE company_invitations SET revoked_at = now() WHERE id = $1', [rows[0].id]);
    const own = await createFirstCompany(client, { userId: 'u3' });
    assert.equal(own.status, 'created');
    assert.notEqual(own.companyId, inviter.companyId);
  });
});

test('PostgreSQL first company: if the audit record cannot be written, no company or membership is kept', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    await client.query('ALTER TABLE audit_logs ADD CONSTRAINT audit_refuses CHECK (action <> \'company.created\')');
    await assert.rejects(createFirstCompany(client, { userId: 'u1' }));
    const counts = await client.query(`SELECT
      (SELECT count(*)::int FROM companies) AS companies,
      (SELECT count(*)::int FROM user_company_memberships) AS memberships,
      (SELECT count(*)::int FROM users WHERE company_id IS NOT NULL) AS users_with_company`);
    assert.deepEqual(counts.rows[0], { companies: 0, memberships: 0, users_with_company: 0 });
  });
});
