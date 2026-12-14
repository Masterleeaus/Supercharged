/**
 * CI-only PostgreSQL fixture for the Front Desk Free AI spending cap tests (issue #542).
 * Creates the restricted desk_app role (test-only; the app does not create roles), then applies
 * migrations 0030 (site connections) and 0038 (ledger, receipts, kill switch) unchanged.
 * Never run against a persistent database.
 */
import { readFileSync } from 'node:fs';
import pg from 'pg';

const MIGRATIONS = [
  new URL('../migrations/0030_tzfd_site_connections.sql', import.meta.url),
  new URL('../migrations/0038_tzfd_free_ai_budget.sql', import.meta.url),
];

export async function prepareFreeAiPostgres(connectionString) {
  if (process.env.TZFD_PG_DISPOSABLE !== 'true') {
    throw new Error('Free AI PostgreSQL fixture requires TZFD_PG_DISPOSABLE=true');
  }
  if (typeof connectionString !== 'string' || connectionString.length === 0) {
    throw new Error('TZFD_PG_INTEGRATION_URL is required');
  }
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(`DO $role$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app') THEN
        CREATE ROLE desk_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
      END IF;
    END $role$;`);
    await client.query('GRANT USAGE ON SCHEMA public TO desk_app');
    // Each migration has its own BEGIN/COMMIT.
    for (const migration of MIGRATIONS) await client.query(readFileSync(migration, 'utf8'));
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  await prepareFreeAiPostgres(process.env.TZFD_PG_INTEGRATION_URL);
  console.log('Disposable Front Desk Free AI PostgreSQL schema prepared (migrations 0030 and 0038).');
}
