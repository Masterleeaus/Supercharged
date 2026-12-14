// Licence: original TitanZero test code. No Mastra or VoltAgent source is copied.
// Issue #471, PR #625: migration 0039 archives every Central sign-in row before it drops the tables,
// stops when a verified link is on record, its down file restores the archived rows, and only the migration
// owner can read the archive: desk_app is refused, and row level security leaves it no rows even if granted.
//
// The database tests run on a scratch database against a real PostgreSQL (CI job tenant-postgres), as a
// non-superuser table owner, because FORCE ROW LEVEL SECURITY on desk_central_identity_links hides rows from
// such an owner. The text checks at the end always run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { connectionUrl, createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const SKIP = enabled ? false : 'set TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL)';
const OWNER = `mig_owner_0039_${process.pid}`;
const up = readFileSync(new URL('../../migrations/0039_drop_central_signin.sql', import.meta.url), 'utf8');
const down = readFileSync(new URL('../../migrations/0039_drop_central_signin.down.sql', import.meta.url), 'utf8');

const LINKS_DDL = `CREATE TABLE desk_central_identity_links (
 issuer text NOT NULL, subject text NOT NULL, company_id uuid NOT NULL, user_id varchar(255) NOT NULL,
 status varchar(20) NOT NULL DEFAULT 'verified', revision bigint NOT NULL DEFAULT 1,
 PRIMARY KEY (issuer, subject, company_id))`;

async function withOwnerScratch(fn) {
  const admin = new pg.Client({ connectionString: connectionUrl() });
  await admin.connect();
  await ensureRestrictedRole(admin);
  await admin.query(`DO $r$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${OWNER}') THEN
      CREATE ROLE ${OWNER} NOLOGIN NOSUPERUSER NOBYPASSRLS;
    END IF; END $r$;`);
  const scratch = await createScratchDatabase();
  const client = new pg.Client({ connectionString: scratch.url });
  await client.connect();
  try {
    await client.query(`GRANT CREATE ON SCHEMA public TO ${OWNER}`);
    await client.query(`SET ROLE ${OWNER}`);
    await fn(client);
  } finally {
    await client.end();
    await scratch.drop();
    await admin.query(`DROP ROLE IF EXISTS ${OWNER}`);
    await admin.end();
  }
}

/** Builds the three Central tables the way production has them, with rows, as the non-superuser owner. */
async function seed(client, linkStatus) {
  await client.query(readMigration('0019_central_sso_pending_logins'));
  await client.query(readMigration('0025_central_link_nonces'));
  await client.query(LINKS_DDL);
  await client.query(
    `INSERT INTO desk_central_identity_links VALUES ('https://issuer.test', 'sub-1', '11111111-1111-4111-8111-111111111111', 'u1', $1, 2)`,
    [linkStatus],
  );
  await client.query(`ALTER TABLE desk_central_identity_links ENABLE ROW LEVEL SECURITY`);
  await client.query(`ALTER TABLE desk_central_identity_links FORCE ROW LEVEL SECURITY`);
  await client.query(`CREATE POLICY scope ON desk_central_identity_links FOR SELECT TO desk_app
    USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid)`);
  await client.query(`INSERT INTO central_sso_pending_logins (state_hash, code_verifier, nonce, expires_at)
    VALUES (repeat('a', 64), repeat('v', 43), 'n1', now()), (repeat('b', 64), repeat('v', 43), 'n2', now())`);
  await client.query(`INSERT INTO central_link_issued_nonces VALUES (repeat('x', 22), 1), (repeat('y', 22), 2), (repeat('z', 22), 3)`);
}

async function tables(client) {
  const { rows } = await client.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`);
  return rows.map((r) => r.tablename);
}

const count = async (client, table) => Number((await client.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);

test('FORCE row security hides the links from the owner, which is why 0039 switches it off first', { skip: SKIP }, async () => {
  await withOwnerScratch(async (client) => {
    await seed(client, 'revoked');
    assert.equal(await count(client, 'desk_central_identity_links'), 0);
  });
});

test('0039 archives every row with matching counts, then drops the Central tables', { skip: SKIP }, async () => {
  await withOwnerScratch(async (client) => {
    await seed(client, 'revoked');
    await client.query(up);
    assert.deepEqual(await tables(client), ['central_signin_archive', 'central_signin_archive_runs']);
    const { rows } = await client.query(
      `SELECT source_table, rows_found::int, rows_archived::int FROM central_signin_archive_runs ORDER BY source_table`,
    );
    assert.deepEqual(rows, [
      { source_table: 'central_link_issued_nonces', rows_found: 3, rows_archived: 3 },
      { source_table: 'central_sso_pending_logins', rows_found: 2, rows_archived: 2 },
      { source_table: 'desk_central_identity_links', rows_found: 1, rows_archived: 1 },
    ]);
    const link = await client.query(`SELECT row_data FROM central_signin_archive WHERE source_table = 'desk_central_identity_links'`);
    assert.equal(link.rows[0].row_data.subject, 'sub-1');
    assert.equal(link.rows[0].row_data.status, 'revoked');
  });
});

test('0039 stops on a verified link and leaves every table, row and setting as it was', { skip: SKIP }, async () => {
  await withOwnerScratch(async (client) => {
    await seed(client, 'verified');
    await assert.rejects(client.query(up), /Migration 0039 stopped: 1 verified Central link/);
    await client.query('ROLLBACK');
    assert.deepEqual(await tables(client), ['central_link_issued_nonces', 'central_sso_pending_logins', 'desk_central_identity_links']);
    assert.equal(await count(client, 'central_sso_pending_logins'), 2);
    assert.equal(await count(client, 'central_link_issued_nonces'), 3);
    const force = await client.query(`SELECT relforcerowsecurity FROM pg_class WHERE relname = 'desk_central_identity_links'`);
    assert.equal(force.rows[0].relforcerowsecurity, true);
  });
});

test('the down file restores archived rows, including tables an operator re-creates, and is safe to run twice', { skip: SKIP }, async () => {
  await withOwnerScratch(async (client) => {
    await seed(client, 'revoked');
    await client.query(up);
    await client.query(down);
    assert.equal(await count(client, 'central_link_issued_nonces'), 3);

    await client.query(readMigration('0019_central_sso_pending_logins'));
    await client.query(LINKS_DDL);
    await client.query(down);
    await client.query(down);
    assert.equal(await count(client, 'central_link_issued_nonces'), 3);
    assert.equal(await count(client, 'central_sso_pending_logins'), 2);
    const links = await client.query(`SELECT status, revision::int FROM desk_central_identity_links`);
    assert.deepEqual(links.rows, [{ status: 'revoked', revision: 2 }]);
    assert.equal(await count(client, 'central_signin_archive'), 6);
  });
});

test('only the migration owner can read the archive; desk_app is refused even after default and direct grants', { skip: SKIP }, async () => {
  await withOwnerScratch(async (client) => {
    // A default privilege that would otherwise hand desk_app every new table the owner creates.
    await client.query(`ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO desk_app`);
    await client.query(`ALTER DEFAULT PRIVILEGES GRANT USAGE, SELECT ON SEQUENCES TO desk_app`);
    await seed(client, 'revoked');
    await client.query(up);

    assert.equal(await count(client, 'central_signin_archive'), 6, 'the owner reads every archived row');
    assert.equal(await count(client, 'central_signin_archive_runs'), 3);
    const grants = await client.query(`SELECT count(*)::int AS n FROM information_schema.role_table_grants
      WHERE grantee IN ('desk_app', 'PUBLIC') AND table_name IN ('central_signin_archive', 'central_signin_archive_runs')`);
    assert.equal(grants.rows[0].n, 0, 'no grant to desk_app or PUBLIC is left');
    const rls = await client.query(`SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
      WHERE relname IN ('central_signin_archive', 'central_signin_archive_runs') ORDER BY relname`);
    assert.deepEqual(rls.rows.map((r) => [r.relname, r.relrowsecurity, r.relforcerowsecurity]), [
      ['central_signin_archive', true, false],
      ['central_signin_archive_runs', true, false],
    ]);

    await client.query(`RESET ROLE`);
    await client.query(`GRANT USAGE ON SCHEMA public TO desk_app`);
    await client.query(`SET ROLE desk_app`);
    for (const table of ['central_signin_archive', 'central_signin_archive_runs']) {
      await assert.rejects(client.query(`SELECT * FROM ${table}`), /permission denied/, `desk_app cannot read ${table}`);
    }

    // Even a later direct grant by mistake shows desk_app nothing, because no row policy exists.
    await client.query(`RESET ROLE`);
    await client.query(`SET ROLE ${OWNER}`);
    await client.query(`GRANT SELECT ON central_signin_archive, central_signin_archive_runs TO desk_app`);
    await client.query(`RESET ROLE`);
    await client.query(`SET ROLE desk_app`);
    assert.equal(await count(client, 'central_signin_archive'), 0);
    assert.equal(await count(client, 'central_signin_archive_runs'), 0);
    await client.query(`RESET ROLE`);
    await client.query(`SET ROLE ${OWNER}`);
    assert.equal(await count(client, 'central_signin_archive'), 6, 'the owner still reads everything');
  });
});

test('0039 runs cleanly when none of the Central tables exist', { skip: SKIP }, async () => {
  await withOwnerScratch(async (client) => {
    await client.query(up);
    assert.deepEqual(await tables(client), ['central_signin_archive', 'central_signin_archive_runs']);
    assert.equal(await count(client, 'central_signin_archive_runs'), 0);
  });
});

test('text order: row security is relaxed, then the stop, then the archive, then the drops, in one transaction', () => {
  const at = (needle) => {
    const i = up.indexOf(needle);
    assert.ok(i >= 0, `missing: ${needle}`);
    return i;
  };
  const noforce = at('NO FORCE ROW LEVEL SECURITY');
  const guard = at("status = ''verified''");
  const archive = at('INSERT INTO central_signin_archive');
  const drop = at('DROP TABLE IF EXISTS desk_central_identity_links');
  assert.ok(noforce < guard && guard < archive && archive < drop);
  assert.match(up, /^BEGIN;/m);
  assert.match(up, /^COMMIT;/m);
  assert.doesNotMatch(down, /DROP TABLE[^;]*central_signin_archive/);
  const lockdown = at('$lockdown$');
  assert.ok(lockdown < archive, 'archive tables are locked down before rows are copied in');
  assert.match(up, /REVOKE ALL ON %s %I FROM desk_app/);
  assert.match(up, /ALTER TABLE central_signin_archive ENABLE ROW LEVEL SECURITY;/);
  assert.match(up, /ALTER TABLE central_signin_archive_runs ENABLE ROW LEVEL SECURITY;/);
  assert.doesNotMatch(up, /central_signin_archive(_runs)? FORCE ROW LEVEL SECURITY/, 'the owner keeps access, so the down file can restore');
  assert.match(readFileSync(new URL('../../docs/CENTRAL_SIGNIN_ARCHIVE.md', import.meta.url), 'utf8'), /30 days after 0039 ran/);
});
