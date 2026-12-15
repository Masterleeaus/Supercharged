// #489: users.list reads the canonical staff directory (migration 0062) on real PostgreSQL as restricted desk_app.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createGroup04ToolDefinitions } from '../../server/workforce/tools/handlers/group-04.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const OWNER = '33333333-3333-4333-8333-333333333333';
const MEMBER = '44444444-4444-4444-8444-444444444444';
const OUTSIDE = '55555555-5555-4555-8555-555555555555';
const INACTIVE = '66666666-6666-4666-8666-666666666666';
const DELETED = '77777777-7777-4777-8777-777777777777';
const GUEST = '88888888-8888-4888-8888-888888888888';

test('users.list returns only active staff of the pinned company, by id and name, through workforce_list_staff', { skip: enabled ? false : 'requires disposable PostgreSQL' }, async () => {
  const scratch = await createScratchDatabase();
  const db = new pg.Client({ connectionString: scratch.url });
  const pool = new pg.Pool({ connectionString: scratch.url });
  await db.connect();
  try {
    await ensureRestrictedRole(db);
    await db.query("CREATE TABLE users(id varchar PRIMARY KEY,name text NOT NULL DEFAULT '',email text,password text,is_active boolean NOT NULL DEFAULT true,is_deleted boolean NOT NULL DEFAULT false)");
    await db.query('CREATE TABLE user_company_memberships(user_id varchar NOT NULL REFERENCES users(id),company_id uuid NOT NULL,role text NOT NULL,PRIMARY KEY(user_id,company_id))');
    await db.query(
      "INSERT INTO users(id,name,email,password) VALUES($1,'Zoe Owner','zoe@example.test','hash'),($2,'adam Member','adam@example.test','hash'),($3,'Outside Staff',null,null),($4,'Inactive Staff',null,null),($5,'Deleted Staff',null,null),($6,'Guest Person',null,null),('legacy-id','Legacy Owner',null,null)",
      [OWNER, MEMBER, OUTSIDE, INACTIVE, DELETED, GUEST],
    );
    await db.query('UPDATE users SET is_active=false WHERE id=$1', [INACTIVE]);
    await db.query('UPDATE users SET is_deleted=true WHERE id=$1', [DELETED]);
    await db.query(
      "INSERT INTO user_company_memberships VALUES($1,$7,'owner'),($2,$7,'member'),($3,$8,'member'),($4,$7,'member'),($5,$7,'admin'),($6,$7,'guest'),('legacy-id',$7,'owner')",
      [OWNER, MEMBER, OUTSIDE, INACTIVE, DELETED, GUEST, A, B],
    );

    // Fresh, then repeat: the migration is safe to run twice.
    await db.query(readMigration('0062_workforce_staff_directory'));
    await db.query(readMigration('0062_workforce_staff_directory'));

    const scope = (company, fn) => withTenant(pool, company, fn, { appRole: 'desk_app' });
    const staff = (c, company) => c.query('SELECT * FROM public.workforce_list_staff($1)', [company]).then((r) => r.rows);

    // Active owner, admin and member staff with canonical ids, ordered by name ignoring case. No login fields.
    assert.deepEqual(await scope(A, (c) => staff(c, A)), [
      { company_id: A, id: MEMBER, name: 'adam Member' },
      { company_id: A, id: OWNER, name: 'Zoe Owner' },
    ]);
    assert.deepEqual(await scope(B, (c) => staff(c, B)), [{ company_id: B, id: OUTSIDE, name: 'Outside Staff' }]);

    // Another company, or none, is refused; desk_app still cannot read users or memberships directly.
    await assert.rejects(scope(A, (c) => staff(c, B)), { code: '42501' });
    await assert.rejects(scope(A, (c) => staff(c, null)), { code: '42501' });
    await assert.rejects(scope(A, (c) => c.query('SELECT id FROM users')), { code: '42501' });
    await assert.rejects(scope(A, (c) => c.query('SELECT user_id FROM user_company_memberships')), { code: '42501' });

    // The real users.list handler, on an executor bound to the tenant transaction, as the tenant read binding runs it.
    const listFor = (company) =>
      scope(company, async (client) => {
        const executor = { query: async (text, values) => { const r = await client.query(text, values); return { rows: r.rows, rowCount: r.rows.length }; } };
        const usersList = createGroup04ToolDefinitions({ db: executor }).find((d) => d.id === 'users.list');
        return usersList.handler({}, { companyId: company, signal: new AbortController().signal });
      });
    const listed = await listFor(A);
    assert.deepEqual(listed.rows, [
      { id: MEMBER, name: 'adam Member', isActive: true },
      { id: OWNER, name: 'Zoe Owner', isActive: true },
    ]);
    assert.equal(listed.truncated, false);
    assert.doesNotMatch(JSON.stringify(listed), /example\.test|hash|Outside|Inactive|Deleted|Guest|Legacy/);
    assert.deepEqual((await listFor(B)).rows, [{ id: OUTSIDE, name: 'Outside Staff', isActive: true }]);

    // A removed membership leaves the directory at once.
    await db.query('DELETE FROM user_company_memberships WHERE user_id=$1 AND company_id=$2', [MEMBER, A]);
    assert.deepEqual((await listFor(A)).rows.map((r) => r.id), [OWNER]);

    // Rollback drops only the lookup, and the migration applies again afterwards.
    await db.query(readMigration('0062_workforce_staff_directory', 'down'));
    assert.equal((await db.query("SELECT to_regprocedure('public.workforce_list_staff(uuid)') AS fn")).rows[0].fn, null);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n, 7);
    await db.query(readMigration('0062_workforce_staff_directory'));
    assert.deepEqual((await scope(A, (c) => staff(c, A))).map((r) => r.id), [OWNER]);
  } finally {
    await pool.end();
    await db.end();
    await scratch.drop();
  }
});
