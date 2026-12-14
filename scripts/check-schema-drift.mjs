/**
 * Schema drift check against a real migrated database (issue #696).
 *
 * Compares every table and column declared in shared/schema.ts (the Drizzle schema the app reads and
 * writes) with what actually exists in the database at SCHEMA_DRIFT_PG_URL, and fails when the database
 * is missing any declared table, column or index.
 *
 * Point it at a database built ONLY from the migration chain (base 0000 plus the manifest in
 * scripts/run-safe-migration.mjs), as the boot job does. It never uses `drizzle-kit push`, so it shows
 * what a fresh install really gets.
 *
 * Read-only: it runs one query against information_schema and pg_indexes and changes nothing.
 * Extra tables or columns in the database are allowed (old installs carry retired columns).
 *
 * Usage: SCHEMA_DRIFT_PG_URL=postgres://... node scripts/check-schema-drift.mjs
 * Exit 0 when nothing is missing, 1 when anything is missing, 2 on bad setup.
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Reads the Drizzle tables from shared/schema.ts as { name, columns: [...], indexes: [...] }. */
export async function declaredTables(schemaPath = resolve(ROOT, 'shared/schema.ts')) {
  const { register } = await import('tsx/esm/api');
  register();
  const { is } = await import('drizzle-orm');
  const { PgTable, getTableConfig } = await import('drizzle-orm/pg-core');
  const mod = await import(pathToFileURL(schemaPath).href);
  const tables = new Map();
  for (const value of Object.values(mod)) {
    if (!is(value, PgTable)) continue;
    const config = getTableConfig(value);
    if (config.schema && config.schema !== 'public') continue;
    if (tables.has(config.name)) continue;
    tables.set(config.name, {
      name: config.name,
      columns: config.columns.map((c) => c.name),
      indexes: config.indexes.map((i) => i.config.name).filter(Boolean),
    });
  }
  return [...tables.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Pure comparison, so it can be unit-tested without a database. */
export function compareSchema(declared, actual) {
  const missingTables = [];
  const missingColumns = [];
  const missingIndexes = [];
  for (const table of declared) {
    const live = actual.tables.get(table.name);
    if (!live) {
      missingTables.push(table.name);
      continue;
    }
    for (const column of table.columns) if (!live.has(column)) missingColumns.push(`${table.name}.${column}`);
    for (const index of table.indexes) if (!actual.indexes.has(index)) missingIndexes.push(`${table.name}: ${index}`);
  }
  return { missingTables, missingColumns, missingIndexes };
}

export async function liveSchema(client) {
  const { rows: cols } = await client.query(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'",
  );
  const { rows: idx } = await client.query("SELECT indexname FROM pg_indexes WHERE schemaname = 'public'");
  const tables = new Map();
  for (const r of cols) {
    if (!tables.has(r.table_name)) tables.set(r.table_name, new Set());
    tables.get(r.table_name).add(r.column_name);
  }
  return { tables, indexes: new Set(idx.map((r) => r.indexname)) };
}

async function main() {
  const url = process.env.SCHEMA_DRIFT_PG_URL;
  if (!url) {
    console.error('SCHEMA DRIFT: SCHEMA_DRIFT_PG_URL is required');
    process.exit(2);
  }
  const declared = await declaredTables();
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  let result;
  try {
    result = compareSchema(declared, await liveSchema(client));
  } finally {
    await client.end();
  }
  const columnCount = declared.reduce((n, t) => n + t.columns.length, 0);
  console.log(`Checked ${declared.length} Drizzle tables and ${columnCount} columns from shared/schema.ts.`);
  const { missingTables, missingColumns, missingIndexes } = result;
  for (const t of missingTables) console.error(`MISSING TABLE   ${t}`);
  for (const c of missingColumns) console.error(`MISSING COLUMN  ${c}`);
  for (const i of missingIndexes) console.error(`MISSING INDEX   ${i}`);
  const total = missingTables.length + missingColumns.length + missingIndexes.length;
  if (total > 0) {
    console.error(
      `SCHEMA DRIFT: ${missingTables.length} table(s), ${missingColumns.length} column(s) and ${missingIndexes.length} index(es) `
      + 'are declared in shared/schema.ts but no migration creates them. Add a reviewed migration to the manifest, '
      + 'or remove the declaration and the code that reads it.',
    );
    process.exit(1);
  }
  console.log('PASS no declared table, column or index is missing from the migrated database.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`SCHEMA DRIFT: ${error.message}`);
    process.exit(2);
  });
}
