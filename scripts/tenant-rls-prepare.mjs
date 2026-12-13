/**
 * CI-only PostgreSQL fixture for the company-table RLS test (issues #127 and #566 to #579).
 *
 * Builds a fresh database (TENANT_RLS_DB, default tenant_rls) on a disposable server, creates every
 * table listed in tests/postgres/support/tenant-rls-tables.mjs from its Drizzle declaration (foreign
 * keys left out, so each table stands alone), creates the restricted desk_app role (test-only; the
 * app does not create roles), then applies migration 0031 and candidate 0032 unchanged.
 * Never run against a persistent database.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { register } from 'tsx/esm/api';
import { TENANT_RLS_TABLES } from '../tests/postgres/support/tenant-rls-tables.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const MIGRATION_0031 = join(ROOT, 'migrations/0031_tenant_rls_company_tables.sql');
export const CANDIDATE_0032 = join(ROOT, 'migrations/candidates/0032_legacy_company_id_not_null.sql');
export const DB_NAME = process.env.TENANT_RLS_DB || 'tenant_rls';
const SAFE_DB = /^[a-z_][a-z0-9_]{0,62}$/;

export function tenantRlsUrl(adminUrl, db = DB_NAME) {
  const u = new URL(adminUrl);
  u.pathname = `/${db}`;
  return u.toString();
}

function schemaFiles() {
  const files = [join(ROOT, 'shared/schema.ts')];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name !== 'archive' && name !== 'node_modules') walk(full);
      } else if (name.endsWith('.ts') && !name.includes('.test.') && !name.includes('DRAFT')
        && /pgTable\(/.test(readFileSync(full, 'utf8'))) {
        files.push(full);
      }
    }
  };
  walk(join(ROOT, 'server'));
  return files;
}

/** Returns CREATE TYPE statements for every enum, and CREATE TABLE plus index statements per table. */
export async function buildDdl(tableNames = TENANT_RLS_TABLES) {
  register();
  const { is } = await import('drizzle-orm');
  const { PgTable, getTableConfig, isPgEnum } = await import('drizzle-orm/pg-core');
  const api = await import('drizzle-kit/api');
  const wanted = new Set(tableNames);
  const tables = new Map();
  const enums = {};
  for (const file of schemaFiles()) {
    let mod;
    try { mod = await import(file); } catch { continue; }
    for (const [key, value] of Object.entries(mod)) {
      if (isPgEnum(value)) { enums[`enum_${value.enumName}`] = value; continue; }
      if (is(value, PgTable)) {
        const name = getTableConfig(value).name;
        if (wanted.has(name) && !tables.has(name)) tables.set(name, { [key]: value });
      }
    }
  }
  const missing = tableNames.filter((t) => !tables.has(t));
  if (missing.length) throw new Error(`No Drizzle declaration found for: ${missing.join(', ')}`);
  const empty = await api.generateDrizzleJson({});
  const enumsOnly = await api.generateDrizzleJson(enums);
  const enumDdl = await api.generateMigration(empty, enumsOnly);
  const tableDdl = new Map();
  for (const [name, exportObj] of tables) {
    const statements = await api.generateMigration(enumsOnly, await api.generateDrizzleJson({ ...enums, ...exportObj }));
    tableDdl.set(name, statements.filter((s) => !/FOREIGN KEY/i.test(s)));
  }
  return { enumDdl, tableDdl };
}

async function runEach(client, statements) {
  for (const s of statements) {
    try {
      await client.query(s);
    } catch (error) {
      // 42710 duplicate object, 42P07 duplicate relation (an index name two tables share).
      if (error.code !== '42710' && error.code !== '42P07') throw new Error(`${error.message}\n${s}`);
    }
  }
}

export async function prepareTenantRlsPostgres(adminUrl) {
  if (process.env.TENANT_PG_DISPOSABLE !== 'true') {
    throw new Error('Tenant RLS PostgreSQL fixture requires TENANT_PG_DISPOSABLE=true');
  }
  if (typeof adminUrl !== 'string' || adminUrl.length === 0) throw new Error('TENANT_PG_INTEGRATION_URL is required');
  if (!SAFE_DB.test(DB_NAME)) throw new Error('TENANT_RLS_DB must be a plain lower-case name');
  const { enumDdl, tableDdl } = await buildDdl();

  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB_NAME}`);
    await admin.query(`DO $role$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app') THEN
        CREATE ROLE desk_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
      END IF;
    END $role$;`);
  } finally {
    await admin.end();
  }

  const client = new pg.Client({ connectionString: tenantRlsUrl(adminUrl) });
  await client.connect();
  try {
    await client.query('GRANT USAGE ON SCHEMA public TO desk_app');
    await runEach(client, enumDdl);
    for (const statements of tableDdl.values()) await runEach(client, statements);
    for (const file of [MIGRATION_0031, CANDIDATE_0032]) {
      await client.query('BEGIN');
      try {
        await client.query(readFileSync(file, 'utf8'));
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await client.end();
  }
  return { tables: tableDdl.size };
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  const { tables } = await prepareTenantRlsPostgres(process.env.TENANT_PG_INTEGRATION_URL);
  console.log(`tenant RLS fixture ready: ${tables} tables in ${DB_NAME}`);
}
