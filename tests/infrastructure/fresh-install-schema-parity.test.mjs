// Issue #696: a database built only from the migration chain must have every table, column and index
// shared/schema.ts declares, or sign-in fails on a fresh install. The live check runs in the boot job
// (scripts/boot-check-fresh-db.mjs); these tests pin the pieces that do not need a database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { listedMigrations } from '../../scripts/check-migration-inventory.mjs';
import { compareSchema, declaredTables } from '../../scripts/check-schema-drift.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');
const UP = read('migrations/0055_fresh_install_schema_parity.sql');
const DOWN = read('migrations/0055_fresh_install_schema_parity.down.sql');
const code = (sql) => sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');

test('0055 retains its published journal position immediately after 0054', () => {
  const files = listedMigrations(read('scripts/run-safe-migration.mjs')).map((e) => e.file);
  const position = files.indexOf('0055_fresh_install_schema_parity.sql');
  assert.ok(position > 0);
  assert.equal(files[position - 1], '0054_booking_quote_link.sql');
  const { entries } = JSON.parse(read('migrations/meta/_journal.json'));
  const journalPosition = entries.findIndex(entry => entry.tag === '0055_fresh_install_schema_parity');
  assert.ok(journalPosition > 0);
  assert.equal(entries[journalPosition].idx, 55);
  assert.equal(entries[journalPosition - 1].idx, 54);
  assert.equal(entries[journalPosition - 1].tag, '0054_booking_quote_link');
  assert.equal(entries.filter(entry => entry.tag === '0055_fresh_install_schema_parity').length, 1);
});

const arrayIn = (sql, name) => {
  const body = sql.split(`${name} text[] := `)[1];
  assert.ok(body, `${name} is declared`);
  return [...body.split(';')[0].matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
};

test('0055 turns on RLS only for tables in 0031\'s list that it gives a company_id', () => {
  const rls31 = read('migrations/0031_tenant_rls_company_tables.sql');
  const list31 = new Set([...arrayIn(rls31, 'not_null_tables'), ...arrayIn(rls31.split('all_tables text[] := not_null_tables ||')[1].replace(/^ ARRAY/, 'x text[] := ARRAY'), 'x')]);
  const mine = arrayIn(UP, 'rls_tables');
  assert.equal(mine.length, 63);
  const gainsCompany = new Set([
    ...[...UP.matchAll(/ALTER TABLE public\.(\w+) ADD COLUMN IF NOT EXISTS "company_id"/g)].map((m) => m[1]),
    ...[...UP.matchAll(/CREATE TABLE IF NOT EXISTS public\.(workforce_\w+) \(/g)].map((m) => m[1]),
  ]);
  for (const table of mine) {
    assert.ok(list31.has(table), `${table} is in 0031's list`);
    assert.ok(gainsCompany.has(table), `${table} gets company_id in 0055`);
  }
  for (const table of gainsCompany) {
    if (list31.has(table)) assert.ok(mine.includes(table), `${table} gets company_id here and is in 0031's list`);
  }
  assert.ok(!mine.includes('users'), 'users stays out, as in 0031');
});

test('0055 adds the sign-in columns the login query reads', () => {
  for (const table of ['users', 'refresh_tokens', 'otp_verifications', 'user_subscriptions', 'notifications', 'payment_webhook_queue']) {
    assert.match(UP, new RegExp(`ALTER TABLE public\\.${table} ADD COLUMN IF NOT EXISTS "company_id" uuid;`), table);
  }
});

test('0055 only adds: no table or column is dropped and no row is changed', () => {
  const sql = code(UP);
  assert.doesNotMatch(sql, /\bDROP\s+(TABLE|COLUMN|INDEX|SCHEMA)\b/i);
  assert.doesNotMatch(sql, /\b(DELETE\s+FROM|UPDATE\s+\w|TRUNCATE)\b/i);
  assert.doesNotMatch(sql, /ADD COLUMN (?!IF NOT EXISTS)/, 'every ADD COLUMN is IF NOT EXISTS');
  assert.doesNotMatch(sql, /CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/, 'every CREATE INDEX is IF NOT EXISTS');
  assert.doesNotMatch(sql, /CREATE TABLE (?!IF NOT EXISTS)/, 'every CREATE TABLE is IF NOT EXISTS');
});

test('0055 creates all five workforce runtime tables with company_id NOT NULL', () => {
  for (const table of ['workforce_runs', 'workforce_tasks', 'workforce_tool_calls', 'workforce_audit_events', 'workforce_agents']) {
    const block = UP.split(`CREATE TABLE IF NOT EXISTS public.${table} (`)[1];
    assert.ok(block, `${table} is created`);
    assert.match(block.split(');')[0], /company_id\s+uuid NOT NULL/, `${table}.company_id`);
  }
  assert.match(UP, /'workforce\.export'\)\)/, 'the export audit kind the runtime writes is allowed');
});

test('0055 down is one transaction, keeps columns, and refuses to drop workforce tables that hold rows', () => {
  const sql = code(DOWN);
  assert.match(sql, /^BEGIN;/m);
  assert.match(sql, /^COMMIT;\s*$/m);
  assert.doesNotMatch(sql, /DROP COLUMN/i);
  assert.match(sql, /RAISE EXCEPTION '0055 down: % has rows/);
});

test('compareSchema reports missing tables, columns and indexes, and allows extra ones', () => {
  const declared = [
    { name: 'users', columns: ['id', 'company_id'], indexes: ['users_company_id_idx'] },
    { name: 'workforce_runs', columns: ['id'], indexes: [] },
  ];
  const actual = {
    tables: new Map([['users', new Set(['id', 'legacy_extra'])], ['old_table', new Set(['id'])]]),
    indexes: new Set(['some_other_idx']),
  };
  assert.deepEqual(compareSchema(declared, actual), {
    missingTables: ['workforce_runs'],
    missingColumns: ['users.company_id'],
    missingIndexes: ['users: users_company_id_idx'],
  });
  const full = {
    tables: new Map([['users', new Set(['id', 'company_id'])], ['workforce_runs', new Set(['id'])]]),
    indexes: new Set(['users_company_id_idx']),
  };
  assert.deepEqual(compareSchema(declared, full), { missingTables: [], missingColumns: [], missingIndexes: [] });
});

test('the drift check reads the real Drizzle schema, including users.company_id', async () => {
  const tables = await declaredTables();
  const users = tables.find((t) => t.name === 'users');
  assert.ok(users, 'users is declared');
  assert.ok(users.columns.includes('company_id'));
  assert.ok(users.indexes.includes('users_company_id_idx'));
  assert.ok(tables.length > 100, `found ${tables.length} tables`);
});
