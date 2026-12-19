-- #648 (under #471 phase 5): restricted role for the login credential store.
-- auth_login is NOLOGIN. This migration creates no login user and no password; operators create a
-- LOGIN user that is a member of auth_login (docs/working/AUTH_LOGIN_ROLE_PROVISIONING.md) and give its
-- URL to AUTH_DATABASE_URL. Legacy layout only: grants cover the columns that
-- server/auth/credential-store.ts uses on main today. Two-step and invitation tables are added
-- when their store code lands. Moving to the auth schema is a later step (AUTH_SCHEMA_HANDOFF.md).
-- Rollback revokes this database's access but leaves the empty NOLOGIN role because PostgreSQL roles
-- are cluster-wide and may be referenced by other databases.
DO $guard$
BEGIN
 IF current_user IN ('desk_app','auth_login')
 THEN RAISE EXCEPTION 'Run the auth_login migration as the owner role, not %', current_user; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app'
    AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcanlogin)
 THEN RAISE EXCEPTION 'auth_login boundary requires restricted desk_app (run 0071 first)'; END IF;
 IF to_regclass('public.users') IS NULL OR to_regclass('public.otp_verifications') IS NULL
    OR to_regclass('public.refresh_tokens') IS NULL
 THEN RAISE EXCEPTION 'Missing canonical credential tables for auth_login'; END IF;
END $guard$;

DO $role$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='auth_login') THEN
  CREATE ROLE auth_login NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
 END IF;
END $role$;

-- Fail closed if a pre-existing auth_login is more powerful than this role, or is linked to desk_app.
DO $check$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='auth_login'
    AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolcanlogin OR rolreplication))
 THEN RAISE EXCEPTION 'auth_login must not log in and must lack superuser, bypassrls, create role, create db or replication'; END IF;
 IF pg_has_role('desk_app','auth_login','MEMBER') OR pg_has_role('auth_login','desk_app','MEMBER')
 THEN RAISE EXCEPTION 'auth_login must not be linked to desk_app'; END IF;
END $check$;

-- Table privileges: only the two tables the store owns outright.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.otp_verifications, public.refresh_tokens TO auth_login;

-- users: column privileges only. No access to other identity or business columns.
GRANT SELECT (id, email, password) ON public.users TO auth_login;
GRANT UPDATE (password, updated_at) ON public.users TO auth_login;

-- Row policies for auth_login. Owner decision (#648): no open policy. The login path must set
-- app.company_id (the same setting the tenant RLS migrations use) before it reads or writes these
-- tables. Rows with no company, or a different company, are invisible and cannot be written.
-- Not BYPASSRLS: no other role gains access, and desk_app stays tenant-scoped.
DROP POLICY IF EXISTS auth_login_credential_access ON public.otp_verifications;
CREATE POLICY auth_login_credential_access ON public.otp_verifications
 FOR ALL TO auth_login
 USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid)
 WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);
DROP POLICY IF EXISTS auth_login_credential_access ON public.refresh_tokens;
CREATE POLICY auth_login_credential_access ON public.refresh_tokens
 FOR ALL TO auth_login
 USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid)
 WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);
