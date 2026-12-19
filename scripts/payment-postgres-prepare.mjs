/**
 * CI-only PostgreSQL fixture for the Stripe subscription test (issue #707).
 * Builds the full schema on an empty, disposable database: the base schema (0000, which the migration manifest
 * does not include) and then the manifest through scripts/run-safe-migration.mjs, as a fresh install does.
 * Refuses unless PAYMENT_PG_DISPOSABLE=true and the database has no tables yet. Never run against a real database.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import pg from 'pg';

if (process.env.PAYMENT_PG_DISPOSABLE !== 'true') {
  console.error('Payment PostgreSQL fixture requires PAYMENT_PG_DISPOSABLE=true');
  process.exit(2);
}
const url = process.env.PAYMENT_PG_INTEGRATION_URL;
if (!url) {
  console.error('PAYMENT_PG_INTEGRATION_URL is required');
  process.exit(2);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const { rows } = await client.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'`);
  if (rows[0].n !== 0) {
    console.error('Refusing: the payment test database must be empty');
    process.exit(2);
  }
  const base = readFileSync(new URL('../migrations/0000_damp_spectrum.sql', import.meta.url), 'utf8')
    .split(/-->\s*statement-breakpoint/).map((s) => s.trim()).filter(Boolean);
  for (const statement of base) await client.query(statement);
} finally {
  await client.end();
}

const migrate = spawnSync(process.execPath, ['scripts/run-safe-migration.mjs'], {
  env: { ...process.env, DATABASE_URL: url }, stdio: ['ignore', 'ignore', 'inherit'],
});
if (migrate.status !== 0) {
  console.error('Migrations failed on the disposable payment test database');
  process.exit(1);
}
console.log('Payment test database ready');
