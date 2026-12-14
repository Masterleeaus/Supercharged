// PostgreSQL integration tests for the MVP customer/property schema migration (#629).
// Requires TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL).
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const SKIP = enabled ? false : 'set TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL)';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

async function withDb(work) {
  const scratch = await createScratchDatabase();
  const client = new pg.Client({ connectionString: scratch.url });
  const tenantPool = new pg.Pool({ connectionString: scratch.url });
  await client.connect();
  try {
    await ensureRestrictedRole(client);
    await client.query(`CREATE TABLE companies (
      id uuid PRIMARY KEY,
      name text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )`);
    await work(client, tenantPool);
  } finally {
    await tenantPool.end();
    await client.end();
    await scratch.drop();
  }
}

test('fresh clients/properties schema is created, tenant-isolated and referentially safe', { skip: SKIP }, async () => {
  await withDb(async (client, tenantPool) => {
    await client.query('INSERT INTO companies (id, name) VALUES ($1, \'Alpha\'), ($2, \'Beta\')', [A, B]);
    await client.query(readMigration('0044_clients_properties'));
    await client.query(readMigration('0044_clients_properties'));

    const columns = await client.query(`SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema='public' AND table_name IN ('clients','properties') ORDER BY table_name, ordinal_position`);
    assert.ok(columns.rows.some(row => row.table_name === 'clients' && row.column_name === 'company_id'));
    assert.ok(columns.rows.some(row => row.table_name === 'properties' && row.column_name === 'client_id'));

    const [ca] = (await client.query(
      'INSERT INTO clients (company_id, name) VALUES ($1, $2) RETURNING id',
      [A, 'Alpha customer'],
    )).rows;
    const [cb] = (await client.query(
      'INSERT INTO clients (company_id, name) VALUES ($1, $2) RETURNING id',
      [B, 'Beta customer'],
    )).rows;
    await client.query('INSERT INTO properties (company_id, client_id, address) VALUES ($1, $2, $3), ($4, $5, $6)',
      [A, ca.id, 'A street', B, cb.id, 'B street']);

    await assert.rejects(
      client.query('INSERT INTO clients (company_id, name) VALUES ($1, $2)', [UNKNOWN, 'No company']),
      /foreign key/i,
    );
    await assert.rejects(
      client.query('INSERT INTO properties (company_id, client_id, address) VALUES ($1, $2, $3)', [A, cb.id, 'cross-tenant']),
      /foreign key/i,
    );

    const scoped = await withTenant(tenantPool, A, async (tenant) => {
      const clients = await tenant.query('SELECT name FROM clients ORDER BY name');
      const properties = await tenant.query('SELECT address FROM properties ORDER BY address');
      return {
        clients: clients.rows.map(row => row.name),
        properties: properties.rows.map(row => row.address),
      };
    }, { appRole: 'desk_app' });
    assert.deepEqual(scoped.clients, ['Alpha customer']);
    assert.deepEqual(scoped.properties, ['A street']);
    const scopedB = await withTenant(tenantPool, B, async (tenant) => {
      const clients = await tenant.query('SELECT name FROM clients ORDER BY name');
      return clients.rows.map(row => row.name);
    }, { appRole: 'desk_app' });
    assert.deepEqual(scopedB, ['Beta customer']);

    await assert.rejects(
      withTenant(tenantPool, A, (tenant) => tenant.query(
        'INSERT INTO clients (company_id, name) VALUES ($1, $2)',
        [B, 'Cross-company write'],
      ), { appRole: 'desk_app' }),
      { code: '42501' },
    );

    // Exercise write policies using the actual restricted application role.
    const asCompanyA = async (work) => {
      await client.query('BEGIN');
      try {
        await client.query('SET LOCAL ROLE desk_app');
        await client.query("SELECT set_config('app.company_id', $1, true)", [A]);
        await work();
      } finally {
        await client.query('ROLLBACK');
      }
    };
    await asCompanyA(() => assert.rejects(
      client.query('INSERT INTO clients (company_id, name) VALUES ($1, $2)', [B, 'Forbidden']),
      { code: '42501' }));
    await asCompanyA(() => assert.rejects(
      client.query('INSERT INTO properties (company_id, client_id, address) VALUES ($1, $2, $3)', [B, cb.id, 'Forbidden']),
      { code: '42501' }));
    await asCompanyA(() => assert.rejects(
      client.query('UPDATE clients SET company_id=$1 WHERE id=$2', [B, ca.id]),
      { code: '42501' }));
    await asCompanyA(() => assert.rejects(
      client.query('UPDATE properties SET company_id=$1, client_id=$2 WHERE client_id=$3', [B, cb.id, ca.id]),
      { code: '42501' }));
    await asCompanyA(async () => {
      for (const table of ['clients', 'properties']) {
        assert.equal((await client.query('UPDATE ' + table + ' SET notes=$1 WHERE company_id=$2', ['Forbidden', B])).rowCount, 0);
        assert.equal((await client.query('DELETE FROM ' + table + ' WHERE company_id=$1', [B])).rowCount, 0);
      }
      const own = (await client.query('INSERT INTO clients (company_id, name) VALUES ($1, $2) RETURNING id', [A, 'Allowed'])).rows[0];
      const property = (await client.query('INSERT INTO properties (company_id, client_id, address) VALUES ($1, $2, $3) RETURNING id', [A, own.id, 'Allowed'])).rows[0];
      assert.equal((await client.query('UPDATE clients SET notes=$1 WHERE id=$2', ['Allowed', own.id])).rowCount, 1);
      assert.equal((await client.query('UPDATE properties SET notes=$1 WHERE id=$2', ['Allowed', property.id])).rowCount, 1);
      assert.equal((await client.query('DELETE FROM properties WHERE id=$1', [property.id])).rowCount, 1);
      assert.equal((await client.query('DELETE FROM clients WHERE id=$1', [own.id])).rowCount, 1);
    });

    await client.query(readMigration('0044_clients_properties', 'down'));
    const retained = await client.query('SELECT count(*)::int AS count FROM clients');
    assert.equal(retained.rows[0].count, 2, 'rollback retains customer records');
    const rollbackRls = await client.query(`SELECT relname, relrowsecurity FROM pg_class
      WHERE oid IN ('public.clients'::regclass, 'public.properties'::regclass) ORDER BY relname`);
    assert.deepEqual(rollbackRls.rows.map(row => row.relrowsecurity), [true, true]);
    assert.equal((await client.query("SELECT has_table_privilege('desk_app', 'public.clients', 'SELECT') AS allowed")).rows[0].allowed, false);
  });
});

test('upgrade reconciles existing client/property company IDs before adding FKs', { skip: SKIP }, async () => {
  await withDb(async (client) => {
    await client.query(`CREATE TABLE users (id varchar PRIMARY KEY, company_id uuid, company text)`);
    await client.query('INSERT INTO users VALUES (\'u-a\', $1, \'Alpha Services\')', [A]);
    await client.query(`CREATE TABLE clients (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL,
      name text NOT NULL, email text, phone text, notes text,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await client.query(`CREATE TABLE properties (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, client_id uuid NOT NULL,
      name text, address text NOT NULL, city text, state text, zip text, notes text,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    // Legacy deployments can have a valid single-column FK which does not enforce
    // company ownership. The migration must add the composite FK anyway.
    await client.query('ALTER TABLE properties ADD CONSTRAINT legacy_client_fk FOREIGN KEY (client_id) REFERENCES clients(id)');
    const [clientRow] = (await client.query(
      'INSERT INTO clients (company_id, name) VALUES ($1, $2) RETURNING id', [A, 'Existing customer'],
    )).rows;
    await client.query(
      'INSERT INTO properties (company_id, client_id, address) VALUES ($1, $2, $3)', [A, clientRow.id, 'Existing address'],
    );

    await client.query(readMigration('0044_clients_properties'));
    const company = await client.query('SELECT id::text, name FROM companies WHERE id=$1', [A]);
    assert.equal(company.rows[0].name, 'Alpha Services');
    await client.query('INSERT INTO companies (id, name) VALUES ($1, $2)', [B, 'Beta Services']);
    const [other] = (await client.query('INSERT INTO clients (company_id, name) VALUES ($1, $2) RETURNING id', [B, 'Beta customer'])).rows;
    await client.query(readMigration('0044_clients_properties'));
    const constraints = await client.query(`SELECT conname, convalidated FROM pg_constraint
      WHERE conrelid='public.properties'::regclass AND contype='f' ORDER BY conname`);
    assert.ok(constraints.rows.some(row => row.conname === 'legacy_client_fk'));
    assert.ok(constraints.rows.some(row => row.conname === 'properties_client_fk' && row.convalidated));
    await client.query('BEGIN');
    try {
      await client.query('SET LOCAL ROLE desk_app');
      await client.query("SELECT set_config('app.company_id', $1, true)", [A]);
      await assert.rejects(
        client.query('INSERT INTO properties (company_id, client_id, address) VALUES ($1, $2, $3)', [A, other.id, 'Cross-company parent']),
        { code: '23503' },
      );
    } finally {
      await client.query('ROLLBACK');
    }
    await assert.rejects(
      client.query('INSERT INTO properties (company_id, client_id, address) VALUES ($1, $2, $3)', [A, '22222222-2222-4222-8222-222222222222', 'invalid parent']),
      /foreign key/i,
    );
  });
});

test('customer mutation and canonical audit receipt commit or roll back together', { skip: SKIP }, async () => {
  await withDb(async (client, tenantPool) => {
    const { recordCustomerMutation } = await import('../../server/routes/core/customer-audit.ts');
    await client.query('INSERT INTO companies (id, name) VALUES ($1, $2), ($3, $4)', [A, 'Alpha', B, 'Beta']);
    await client.query(readMigration('0044_clients_properties'));
    // Legacy audit shape from 0000 (no company_id). Exercise the actual skip and upgrade migrations.
    await client.query(`CREATE TABLE audit_logs (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(), user_id varchar,
      action text NOT NULL, resource_type text, resource_id varchar, metadata jsonb,
      severity text NOT NULL DEFAULT 'info', created_at timestamp NOT NULL DEFAULT now()
    )`);
    await client.query("INSERT INTO audit_logs (action, resource_type) VALUES ('user.login', 'legacy')");
    await client.query(readMigration('0031_tenant_rls_company_tables'));
    assert.equal((await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='audit_logs' AND column_name='company_id'")).rows.length, 0);
    await client.query(readMigration('0044a_audit_company_scope'));
    await client.query(readMigration('0044a_audit_company_scope'));
    assert.equal((await client.query("SELECT company_id FROM audit_logs WHERE action='user.login'")).rows[0].company_id, null);
    const insert = async (tenant, name) => (await tenant.query(
      'INSERT INTO clients (company_id, name) VALUES ($1, $2) RETURNING id', [A, name])).rows[0];
    const saved = await withTenant(tenantPool, A, async tenant =>
      recordCustomerMutation(tenant, 'actor-a', A, 'client.create', await insert(tenant, 'Audited')),
      { appRole: 'desk_app' });
    const receipts = await withTenant(tenantPool, A, tenant => tenant.query(
      'SELECT resource_id, company_id::text AS company FROM audit_logs'), { appRole: 'desk_app' });
    assert.deepEqual(receipts.rows, [{ resource_id: saved.id, company: A }]);
    const other = await withTenant(tenantPool, B, tenant => tenant.query('SELECT id FROM audit_logs'), { appRole: 'desk_app' });
    assert.equal(other.rows.length, 0);
    // Deliberately write a mismatched tenant receipt. RLS must reject it and roll back the preceding insert.
    await assert.rejects(withTenant(tenantPool, A, async tenant =>
      recordCustomerMutation(tenant, 'actor-a', B, 'client.create', await insert(tenant, 'Must roll back')),
      { appRole: 'desk_app' }), /Customer mutation audit failed/);
    assert.equal((await client.query("SELECT id FROM clients WHERE name='Must roll back'")).rows.length, 0);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM audit_logs')).rows[0].n, 2);
    // Rollback preserves both receipts and tenant attribution; RLS stays enabled.
    await client.query(readMigration('0044a_audit_company_scope', 'down'));
    const retained = await client.query('SELECT action, company_id::text AS company FROM audit_logs ORDER BY action');
    assert.deepEqual(retained.rows, [{ action: 'client.create', company: A }, { action: 'user.login', company: null }]);
    const afterDown = await withTenant(tenantPool, A, tenant => tenant.query('SELECT id FROM audit_logs'), { appRole: 'desk_app' });
    assert.equal(afterDown.rows.length, 0);
    await client.query(readMigration('0044a_audit_company_scope'));
    const afterUp = await withTenant(tenantPool, A, tenant => tenant.query('SELECT id FROM audit_logs'), { appRole: 'desk_app' });
    assert.equal(afterUp.rows.length, 1);
  });
});
