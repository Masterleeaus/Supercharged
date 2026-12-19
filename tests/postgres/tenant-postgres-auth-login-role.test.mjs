// #648/#471: exercise the restricted authentication role and its credential boundary on real PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createScratchDatabase, enabled, readMigration } from './support/tenancy-migration-chain.mjs';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const loginRole = `tz_auth_login_${process.pid}`;

test('auth_login sees only scoped credential rows and cannot read business-role secrets', { skip: !enabled }, async () => {
  const scratch = await createScratchDatabase();
  const admin = new pg.Client({ connectionString: scratch.url });
  let migrationApplied = false;
  let testLoginCreated = false;
  await admin.connect();
  try {
    await admin.query(`DO $role$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app') THEN
        CREATE ROLE desk_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
      END IF;
    END $role$`);
    await admin.query(`CREATE TABLE public.users (
      id text PRIMARY KEY, email text NOT NULL, password text NOT NULL, role text NOT NULL DEFAULT 'owner', updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await admin.query('CREATE TABLE public.otp_verifications (id serial PRIMARY KEY, company_id uuid NOT NULL, payload text NOT NULL)');
    await admin.query('CREATE TABLE public.refresh_tokens (id serial PRIMARY KEY, company_id uuid NOT NULL, payload text NOT NULL)');
    await admin.query('CREATE TABLE public.user_two_step (id serial PRIMARY KEY)');
    await admin.query('CREATE TABLE public.user_two_step_backup_codes (id serial PRIMARY KEY)');
    await admin.query('CREATE TABLE public.two_step_challenges (id serial PRIMARY KEY)');
    await admin.query('CREATE TABLE public.company_invitations (id serial PRIMARY KEY)');
    await admin.query('GRANT USAGE ON SCHEMA public TO desk_app');
    await admin.query('GRANT SELECT, INSERT, UPDATE, DELETE ON public.otp_verifications, public.refresh_tokens, public.user_two_step, public.user_two_step_backup_codes, public.two_step_challenges, public.company_invitations TO desk_app');
    await admin.query('GRANT SELECT (id, email, role), UPDATE (role, updated_at) ON public.users TO desk_app');
    await admin.query('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO desk_app');
    await admin.query('ALTER TABLE public.otp_verifications ENABLE ROW LEVEL SECURITY');
    await admin.query('ALTER TABLE public.refresh_tokens ENABLE ROW LEVEL SECURITY');

    await admin.query('BEGIN');
    await admin.query(readMigration('0071_restrict_business_credentials'));
    await admin.query('COMMIT');
    await admin.query('BEGIN');
    await admin.query(readMigration('0074_auth_login_restricted_role'));
    await admin.query('COMMIT');
    migrationApplied = true;

    await admin.query(`CREATE ROLE ${loginRole} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE IN ROLE auth_login`);
    testLoginCreated = true;
    await admin.query(`INSERT INTO public.users (id,email,password,role) VALUES ('u1','owner@example.test','hash','owner')`);
    await admin.query('INSERT INTO public.otp_verifications(company_id,payload) VALUES ($1,\'A\'),($2,\'B\')', [A, B]);
    await admin.query('INSERT INTO public.refresh_tokens(company_id,payload) VALUES ($1,\'A\'),($2,\'B\')', [A, B]);

    await admin.query('BEGIN');
    await admin.query(`SET LOCAL ROLE ${loginRole}`);
    await admin.query("SELECT set_config('app.company_id', $1, true)", [A]);
    const otp = await admin.query('SELECT company_id::text FROM public.otp_verifications ORDER BY company_id');
    const refresh = await admin.query('SELECT company_id::text FROM public.refresh_tokens ORDER BY company_id');
    assert.deepEqual(otp.rows.map((row) => row.company_id), [A]);
    assert.deepEqual(refresh.rows.map((row) => row.company_id), [A]);
    assert.equal((await admin.query('SELECT id,email,password FROM public.users')).rowCount, 1);
    await assert.rejects(admin.query('SELECT role FROM public.users'), { code: '42501' });
    await admin.query('ROLLBACK');

    await admin.query('BEGIN');
    await admin.query(`SET LOCAL ROLE ${loginRole}`);
    assert.equal((await admin.query('SELECT id FROM public.otp_verifications')).rowCount, 0, 'no company context reveals no OTP rows');
    await admin.query('ROLLBACK');

    await admin.query('BEGIN');
    await admin.query(`SET LOCAL ROLE ${loginRole}`);
    await admin.query("SELECT set_config('app.company_id', $1, true)", [A]);
    await assert.rejects(
      admin.query('INSERT INTO public.refresh_tokens(company_id,payload) VALUES ($1,\'cross-company\')', [B]),
      { code: '42501' },
    );
    await admin.query('ROLLBACK');

    await admin.query('BEGIN');
    await admin.query('SET LOCAL ROLE desk_app');
    await admin.query("SELECT set_config('app.company_id', $1, true)", [A]);
    await assert.rejects(admin.query('SELECT id FROM public.refresh_tokens'), { code: '42501' });
    await admin.query('ROLLBACK');
  } finally {
    await admin.query('ROLLBACK').catch(() => {});
    if (testLoginCreated) await admin.query(`DROP ROLE IF EXISTS ${loginRole}`).catch(() => {});
    if (migrationApplied) {
      await admin.query(readMigration('0074_auth_login_restricted_role', 'down')).catch(() => {});
    }
    await admin.end();
    await scratch.drop();
  }
});
