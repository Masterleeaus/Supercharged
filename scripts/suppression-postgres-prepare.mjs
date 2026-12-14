/**
 * CI-only PostgreSQL fixture for the durable suppression tests.
 * Creates the restricted desk_app role (test-only; the app does not create roles), then applies
 * migrations 0027, 0033 to 0038 unchanged. Never run against a persistent database.
 */
import { readFileSync } from 'node:fs';
import pg from 'pg';

const MIGRATIONS = [
  new URL('../migrations/0027_comms_suppressions.sql', import.meta.url),
  // Issue #553: consent events, read by the same pre-send gate.
  new URL('../migrations/0033_comms_consent_events.sql', import.meta.url),
  new URL('../migrations/0034_connectors.sql', import.meta.url),
  new URL('../migrations/0035_follow_up_schedules.sql', import.meta.url),
  new URL('../migrations/0036_bridges_and_intake_leads.sql', import.meta.url),
  new URL('../migrations/0037_intake_lead_origin.sql', import.meta.url),
  new URL('../migrations/0038_booking_calendar_events.sql', import.meta.url),
];

export async function prepareSuppressionPostgres(connectionString) {
  if (process.env.SUPPRESSION_PG_DISPOSABLE !== 'true') {
    throw new Error('Suppression PostgreSQL fixture requires SUPPRESSION_PG_DISPOSABLE=true');
  }
  if (typeof connectionString !== 'string' || connectionString.length === 0) {
    throw new Error('SUPPRESSION_PG_INTEGRATION_URL is required');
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
    await client.query('BEGIN');
    try {
      for (const migration of MIGRATIONS) await client.query(readFileSync(migration, 'utf8'));
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  await prepareSuppressionPostgres(process.env.SUPPRESSION_PG_INTEGRATION_URL);
  console.log('Disposable suppression PostgreSQL schema prepared (migrations 0027, 0033 to 0038).');
}
