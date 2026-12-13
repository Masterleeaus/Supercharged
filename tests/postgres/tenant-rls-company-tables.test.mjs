/**
 * Issues #127 and #566 to #579: PostgreSQL row-level security on every company-scoped table
 * (migration 0031, and candidate 0032 for the older nullable tables).
 *
 * For each table, rows for two companies are written by the owner role. Then, through the app's own
 * withTenant() (SET LOCAL ROLE desk_app plus app.company_id), company A must:
 *   - see only its own row,
 *   - fail to change or remove company B's row,
 *   - be refused when it writes a row that names company B,
 *   - see nothing when no company is set.
 * The test also checks that company_id is NOT NULL and the two policies exist.
 * Table names are spelled out in tests/postgres/support/tenant-rls-tables.mjs, which the tenant
 * coverage ratchet reads. Runs in the tenant-rls-postgres CI job after scripts/tenant-rls-prepare.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { TENANT_RLS_GROUPS } from './support/tenant-rls-tables.mjs';
import { enabled, tenantRlsPool, describeTable, rowInsert } from './support/tenant-rls-fixture.mjs';

const pool = enabled ? tenantRlsPool() : null;
test.after(() => pool?.end());

async function asOwner(fn) {
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

async function checkTable(table) {
  const a = randomUUID();
  const b = randomUUID();
  const cols = await asOwner(async (owner) => {
    const described = await describeTable(owner, table);
    assert.ok(described.length > 0, `${table} exists`);
    await owner.query(rowInsert(table, described, a));
    await owner.query(rowInsert(table, described, b));
    const meta = (await owner.query(
      `SELECT c.relrowsecurity AS rls, att.attnotnull AS not_null,
              (SELECT array_agg(policyname::text ORDER BY policyname) FROM pg_policies
                WHERE schemaname = 'public' AND tablename = $1) AS policies
         FROM pg_class c JOIN pg_attribute att ON att.attrelid = c.oid AND att.attname = 'company_id'
        WHERE c.oid = format('public.%I', $1::text)::regclass`, [table])).rows[0];
    assert.equal(meta.rls, true, `${table}: row-level security is on`);
    assert.equal(meta.not_null, true, `${table}: company_id is NOT NULL`);
    assert.ok(meta.policies.includes(`${table}_tenant_boundary`), `${table}: tenant policy exists`);
    assert.ok(meta.policies.includes(`${table}_app_role_access`), `${table}: app role policy exists`);
    return described;
  });

  await withTenant(pool, a, async (client) => {
    const seen = await client.query(
      `SELECT company_id::text AS company_id FROM public."${table}" WHERE company_id IN ($1, $2)`, [a, b]);
    assert.deepEqual(seen.rows.map((r) => r.company_id), [a], `${table}: company A sees only its own row`);
    const changed = await client.query(
      `UPDATE public."${table}" SET company_id = company_id WHERE company_id = $1`, [b]);
    assert.equal(changed.rowCount, 0, `${table}: company A cannot change company B's row`);
    const removed = await client.query(`DELETE FROM public."${table}" WHERE company_id = $1`, [b]);
    assert.equal(removed.rowCount, 0, `${table}: company A cannot remove company B's row`);
  });

  await assert.rejects(
    withTenant(pool, a, (client) => client.query(rowInsert(table, cols, b))),
    (error) => error.code === '42501',
    `${table}: company A cannot write a row for company B`,
  );

  await asOwner(async (client) => {
    await client.query('BEGIN');
    try {
      await client.query('SET LOCAL ROLE desk_app');
      const none = await client.query(`SELECT count(*)::int AS n FROM public."${table}"`);
      assert.equal(none.rows[0].n, 0, `${table}: no company set means no rows`);
    } finally {
      await client.query('ROLLBACK');
    }
  });

  await asOwner(async (owner) => {
    const both = await owner.query(
      `SELECT count(*)::int AS n FROM public."${table}" WHERE company_id IN ($1, $2)`, [a, b]);
    assert.equal(both.rows[0].n, 2, `${table}: company B's row is untouched`);
  });
}

for (const [issue, tables] of Object.entries(TENANT_RLS_GROUPS)) {
  test(`#${issue}: company tables keep companies apart under RLS`, { skip: !enabled }, async (t) => {
    for (const table of tables) {
      await t.test(table, () => checkTable(table));
    }
  });
}
