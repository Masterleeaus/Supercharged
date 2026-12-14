-- #251/#629: make the existing audit_logs company scope real on legacy base installations.
-- 0000 creates audit_logs without company_id; 0031 skips it until the column exists.
-- Historical and platform/global receipts remain nullable. Never infer ownership from
-- an actor's mutable active company. Retain the existing legacy writer compatibility.
BEGIN;
DO $guard$
BEGIN
  IF to_regclass('public.audit_logs') IS NULL THEN
    RAISE EXCEPTION '0044a requires the existing canonical audit_logs table';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
    RAISE EXCEPTION '0044a requires restricted desk_app';
  END IF;
END $guard$;

ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS company_id uuid;
DO $shape$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
      AND table_name='audit_logs' AND column_name='company_id' AND udt_name='uuid') THEN
    RAISE EXCEPTION '0044a requires UUID audit_logs.company_id';
  END IF;
END $shape$;
CREATE INDEX IF NOT EXISTS audit_logs_company_id_idx ON public.audit_logs(company_id);
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA public TO desk_app;
GRANT SELECT, INSERT ON public.audit_logs TO desk_app;

-- Separate named policies so rollback never removes the pre-existing 0031 policy.
DROP POLICY IF EXISTS audit_logs_0044a_select ON public.audit_logs;
CREATE POLICY audit_logs_0044a_select ON public.audit_logs FOR SELECT TO desk_app
  USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);
DROP POLICY IF EXISTS audit_logs_0044a_insert ON public.audit_logs;
CREATE POLICY audit_logs_0044a_insert ON public.audit_logs FOR INSERT TO desk_app
  WITH CHECK (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);

DO $legacy$
DECLARE migration_role text := current_user;
BEGIN
  IF migration_role <> 'desk_app' AND NOT EXISTS (
    SELECT 1 FROM pg_policy WHERE polrelid='public.audit_logs'::regclass AND polname='audit_logs_app_role_access'
  ) THEN
    EXECUTE format('CREATE POLICY audit_logs_app_role_access ON public.audit_logs FOR ALL TO %I USING (true) WITH CHECK (true)', migration_role);
  END IF;
END $legacy$;
COMMIT;
