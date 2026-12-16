// #489: Agent Team approval authority (migration 0067) on real PostgreSQL as restricted desk_app.
// Owner decisions, 16 December 2026: owner or admin may approve; above the company amount only the owner;
// $1,000 by default; only the owner changes the amount.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createTeamApprovalAuthority } from '../../server/workforce/capabilities/team-approval-authority-store.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

test('team approvals: owner always, admin up to the company amount, owner-only amount set by the owner alone', { skip: enabled ? false : 'requires disposable PostgreSQL' }, async () => {
  const scratch = await createScratchDatabase();
  const db = new pg.Client({ connectionString: scratch.url });
  const pool = new pg.Pool({ connectionString: scratch.url, max: 4 });
  await db.connect();
  try {
    await ensureRestrictedRole(db);
    await db.query(`
      CREATE TABLE companies(id uuid PRIMARY KEY,name text NOT NULL);
      CREATE TABLE users(id varchar PRIMARY KEY,name text NOT NULL DEFAULT '',is_active boolean NOT NULL DEFAULT true,is_deleted boolean NOT NULL DEFAULT false);
      CREATE TABLE user_company_memberships(user_id varchar NOT NULL REFERENCES users(id),company_id uuid NOT NULL REFERENCES companies(id),role text NOT NULL,PRIMARY KEY(user_id,company_id));
      CREATE TABLE audit_logs(id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,user_id varchar,company_id uuid,action text NOT NULL,
        resource_type text,resource_id varchar,metadata jsonb,severity text NOT NULL DEFAULT 'info',created_at timestamp NOT NULL DEFAULT now());
      GRANT USAGE ON SCHEMA public TO desk_app;`);
    await db.query("INSERT INTO companies VALUES($1,'A'),($2,'B')", [A, B]);
    await db.query("INSERT INTO users(id) VALUES('a-owner'),('a-admin'),('a-member'),('a-gone'),('b-owner')");
    await db.query("UPDATE users SET is_active=false WHERE id='a-gone'");
    await db.query(
      "INSERT INTO user_company_memberships VALUES('a-owner',$1,'owner'),('a-admin',$1,'admin'),('a-member',$1,'member'),('a-gone',$1,'admin'),('b-owner',$2,'owner')",
      [A, B],
    );
    await db.query(readMigration('0050_business_api_authority'));
    // Fresh, then repeat: the migration is safe to run twice.
    await db.query(readMigration('0067_team_approval_authority'));
    await db.query(readMigration('0067_team_approval_authority'));

    const authority = createTeamApprovalAuthority({ pool });
    const scope = (company, fn) => withTenant(pool, company, fn, { appRole: 'desk_app' });

    // Default $1,000: the admin approves up to and including it; above it, or with no amount, the owner must.
    assert.deepEqual(await authority.read(A, 'a-admin'), { ownerOnlyAboveCents: 100000, revision: null });
    assert.equal(await authority.check(A, 'a-owner', 5_000_000), 'allowed');
    assert.equal(await authority.check(A, 'a-owner', null), 'allowed');
    assert.equal(await authority.check(A, 'a-admin', 100000), 'allowed');
    assert.equal(await authority.check(A, 'a-admin', 100001), 'owner_required');
    assert.equal(await authority.check(A, 'a-admin', null), 'owner_required');
    // Members, inactive staff, outsiders and other companies' owners never approve.
    assert.equal(await authority.check(A, 'a-member', 1), 'forbidden');
    assert.equal(await authority.check(A, 'a-gone', 1), 'forbidden');
    assert.equal(await authority.check(A, 'b-owner', 1), 'forbidden');
    assert.equal(await authority.check(A, 'nobody', 1), 'forbidden');
    await assert.rejects(authority.check(A, 'a-admin', -1), { code: 'invalid' });
    await assert.rejects(authority.read(A, 'a-member'), { code: 'forbidden' });

    // Only the owner changes the amount; the admin and other companies are refused, and nothing is stored.
    await assert.rejects(authority.set(A, 'a-admin', 999_999_00, null), { code: 'forbidden' });
    await assert.rejects(authority.set(A, 'b-owner', 25_000, null), { code: 'forbidden' });
    await assert.rejects(authority.set(A, 'a-owner', 100_000_000_001, null), { code: 'invalid' });
    assert.equal((await db.query('SELECT count(*)::int AS n FROM company_team_approval_limits')).rows[0].n, 0);

    // The owner lowers it to $250: a $300 request now needs the owner.
    assert.deepEqual(await authority.set(A, 'a-owner', 25_000, null), { ownerOnlyAboveCents: 25_000, revision: 1 });
    assert.equal(await authority.check(A, 'a-admin', 30_000), 'owner_required');
    assert.equal(await authority.check(A, 'a-admin', 25_000), 'allowed');
    // Company B keeps the default, and cannot see A's row.
    assert.deepEqual(await authority.read(B, 'b-owner'), { ownerOnlyAboveCents: 100000, revision: null });
    assert.equal((await scope(B, (c) => c.query('SELECT * FROM company_team_approval_limits'))).rows.length, 0);

    // Stale revisions are refused; two owners racing on revision 1 leave exactly one winner.
    await assert.rejects(authority.set(A, 'a-owner', 50_000, null), { code: 'conflict' });
    await assert.rejects(authority.set(A, 'a-owner', 50_000, 7), { code: 'conflict' });
    const raced = await Promise.allSettled([authority.set(A, 'a-owner', 40_000, 1), authority.set(A, 'a-owner', 60_000, 1)]);
    assert.equal(raced.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(raced.find((r) => r.status === 'rejected').reason.code, 'conflict');
    const current = await authority.read(A, 'a-owner');
    assert.equal(current.revision, 2);
    assert.ok([40_000, 60_000].includes(current.ownerOnlyAboveCents));

    // Zero means every amount above nothing needs the owner, but a $0 request can still go to an admin.
    assert.deepEqual(await authority.set(A, 'a-owner', 0, 2), { ownerOnlyAboveCents: 0, revision: 3 });
    assert.equal(await authority.check(A, 'a-admin', 0), 'allowed');
    assert.equal(await authority.check(A, 'a-admin', 1), 'owner_required');

    // desk_app cannot write the table directly or call the functions for another company.
    await assert.rejects(scope(A, (c) => c.query('UPDATE company_team_approval_limits SET owner_only_above_cents=1')), { code: '42501' });
    await assert.rejects(scope(A, (c) => c.query("INSERT INTO company_team_approval_limits(company_id,owner_only_above_cents,updated_by) VALUES($1,1,'x')", [B])), { code: '42501' });
    await assert.rejects(scope(A, (c) => c.query('DELETE FROM company_team_approval_limits')), { code: '42501' });
    await assert.rejects(scope(A, (c) => c.query("SELECT public.team_approval_authority($1,'b-owner',1)", [B])), { code: '42501' });
    await assert.rejects(scope(A, (c) => c.query("SELECT * FROM public.set_team_owner_approval_limit($1,'b-owner',1,null)", [B])), { code: '42501' });

    // Every change has an audit receipt with the old and new amounts; refused attempts have none.
    const audit = (await db.query("SELECT company_id,user_id,action,metadata FROM audit_logs WHERE action='team.approval_limit.set' ORDER BY (metadata->>'revision')::int")).rows;
    assert.equal(audit.length, 3);
    assert.deepEqual(audit[0], { company_id: A, user_id: 'a-owner', action: 'team.approval_limit.set', metadata: { fromCents: 100000, toCents: 25000, revision: 1 } });
    assert.equal(audit[1].metadata.fromCents, 25000);
    assert.deepEqual(audit[2].metadata, { fromCents: current.ownerOnlyAboveCents, toCents: 0, revision: 3 });

    // Losing owner status takes the power away at once.
    await db.query("UPDATE user_company_memberships SET role='member' WHERE user_id='a-owner'");
    assert.equal(await authority.check(A, 'a-owner', 1), 'forbidden');
    await assert.rejects(authority.set(A, 'a-owner', 10, 3), { code: 'forbidden' });

    // Rollback removes everything the migration added.
    await db.query(readMigration('0067_team_approval_authority', 'down'));
    assert.equal((await db.query("SELECT to_regclass('public.company_team_approval_limits') AS t")).rows[0].t, null);
    assert.equal((await db.query("SELECT to_regprocedure('public.team_approval_authority(uuid,text,bigint)') AS f")).rows[0].f, null);
  } finally {
    await pool.end();
    await db.end();
    await scratch.drop();
  }
});
