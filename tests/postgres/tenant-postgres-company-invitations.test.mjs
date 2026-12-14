// Licence: original TitanZero test code. No Mastra or VoltAgent source is copied.
// Issue #471 phase 3, PR #635: against real PostgreSQL, accepting an invitation is all-or-nothing, and a
// platform admin's role change is stored together with its company_role_changes record.
//
// Runs on a scratch database (CI job tenant-postgres). It uses the same store functions the routes use.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createScratchDatabase, enabled, readMigration } from './support/tenancy-migration-chain.mjs';
import { acceptInvitationAtomically, setCompanyRoleAudited } from '../../server/routes/company-membership-store.ts';

const SKIP = enabled ? false : 'set TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL)';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

async function withSchema(fn) {
  const scratch = await createScratchDatabase();
  const client = new pg.Client({ connectionString: scratch.url });
  await client.connect();
  try {
    await client.query(`CREATE TABLE users (id varchar PRIMARY KEY, email text NOT NULL)`);
    await client.query(`INSERT INTO users VALUES ('u1', 'one@example.test'), ('u2', 'two@example.test'), ('admin-1', 'admin@example.test')`);
    await client.query(readMigration('0017_user_company_memberships'));
    await client.query(readMigration('0041_company_invitations'));
    await fn(client);
  } finally {
    await client.end();
    await scratch.drop();
  }
}

async function invite(client, companyId, email, role = 'member', expiresIn = '7 days') {
  const { rows } = await client.query(
    `INSERT INTO company_invitations (company_id, email, role, token_hash, expires_at)
     VALUES ($1::uuid, $2, $3, md5(random()::text), now() + $4::interval) RETURNING id::text AS id`,
    [companyId, email, role, expiresIn],
  );
  return rows[0].id;
}

const openInvite = async (client, id) =>
  (await client.query(`SELECT accepted_at IS NULL AS open FROM company_invitations WHERE id = $1::uuid`, [id])).rows[0].open;
const memberships = async (client, userId) =>
  (await client.query(`SELECT company_id::text AS company, role FROM user_company_memberships WHERE user_id = $1 ORDER BY company_id`, [userId])).rows;

test('a failed membership insert leaves the invitation open; a retry then joins once', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    const id = await invite(client, A, 'one@example.test', 'admin');
    await client.query(`CREATE FUNCTION fail_join() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'join blocked for test'; END $f$`);
    await client.query(`CREATE TRIGGER fail_join BEFORE INSERT ON user_company_memberships FOR EACH ROW EXECUTE FUNCTION fail_join()`);

    await assert.rejects(acceptInvitationAtomically(client, { invitationId: id, userId: 'u1' }), /join blocked for test/);
    assert.equal(await openInvite(client, id), true, 'the claim rolled back');
    assert.deepEqual(await memberships(client, 'u1'), []);

    await client.query(`DROP TRIGGER fail_join ON user_company_memberships`);
    assert.deepEqual(await acceptInvitationAtomically(client, { invitationId: id, userId: 'u1' }), { status: 'joined', companyId: A, role: 'admin' });
    assert.equal(await openInvite(client, id), false);
    assert.deepEqual(await memberships(client, 'u1'), [{ company: A, role: 'admin' }]);

    assert.deepEqual(await acceptInvitationAtomically(client, { invitationId: id, userId: 'u1' }), { status: 'used' });
  });
});

test('expired or cancelled invitations are not claimed', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    const expired = await invite(client, A, 'one@example.test', 'member', '-1 minute');
    assert.deepEqual(await acceptInvitationAtomically(client, { invitationId: expired, userId: 'u1' }), { status: 'used' });
    const cancelled = await invite(client, B, 'one@example.test');
    await client.query(`UPDATE company_invitations SET revoked_at = now() WHERE id = $1::uuid`, [cancelled]);
    assert.deepEqual(await acceptInvitationAtomically(client, { invitationId: cancelled, userId: 'u1' }), { status: 'used' });
    assert.deepEqual(await memberships(client, 'u1'), []);
  });
});

test('a role change and its record commit together; a failed record undoes the change', { skip: SKIP }, async () => {
  await withSchema(async (client) => {
    await client.query(`INSERT INTO user_company_memberships (user_id, company_id) VALUES ('u2', $1::uuid), ('u2', $2::uuid)`, [A, B]);

    const changed = await setCompanyRoleAudited(client, { actorUserId: 'admin-1', companyId: A, targetUserId: 'u2', newRole: 'owner' });
    assert.equal(changed.status, 'changed');
    assert.equal(changed.oldRole, 'member');
    assert.deepEqual(await memberships(client, 'u2'), [{ company: A, role: 'owner' }, { company: B, role: 'member' }]);
    const { rows: records } = await client.query(
      `SELECT company_id::text AS company, target_user_id, actor_user_id, old_role, new_role FROM company_role_changes`);
    assert.deepEqual(records, [{ company: A, target_user_id: 'u2', actor_user_id: 'admin-1', old_role: 'member', new_role: 'owner' }]);

    await client.query(`CREATE FUNCTION fail_record() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'record blocked for test'; END $f$`);
    await client.query(`CREATE TRIGGER fail_record BEFORE INSERT ON company_role_changes FOR EACH ROW EXECUTE FUNCTION fail_record()`);
    await assert.rejects(
      setCompanyRoleAudited(client, { actorUserId: 'admin-1', companyId: B, targetUserId: 'u2', newRole: 'admin' }),
      /record blocked for test/,
    );
    assert.deepEqual(await memberships(client, 'u2'), [{ company: A, role: 'owner' }, { company: B, role: 'member' }], 'role unchanged');

    assert.deepEqual(
      await setCompanyRoleAudited(client, { actorUserId: 'admin-1', companyId: B, targetUserId: 'u1', newRole: 'admin' }),
      { status: 'not_member' },
    );
    assert.equal((await client.query(`SELECT count(*)::int AS n FROM company_role_changes`)).rows[0].n, 1);
  });
});
