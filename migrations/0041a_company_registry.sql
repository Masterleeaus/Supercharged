-- ============================================================
-- Migration 0041a: canonical company registry and tenant boundaries.
--
-- Required by #471 phases 2-4 and #629. The schema already declares companies,
-- but the active migration chain did not create it. This migration reconciles
-- company IDs already present in memberships, legacy users, and auth records
-- before adding referential integrity.
--
-- Existing company IDs are authoritative. Where a display name is available
-- in users.company it is retained; otherwise a neutral placeholder is created
-- from the UUID. No user is assigned to a company and no membership/role is
-- inferred or changed here.
--
-- Company registry rows and historical role records are retained by the down
-- migration. Reversal removes this migration's FK/RLS enforcement, not data.
-- Idempotent and safe to re-run.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

DO $shape$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'id'
      AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'name'
      AND data_type = 'text'
  ) THEN
    RAISE EXCEPTION 'Migration 0043: public.companies exists with an incompatible shape';
  END IF;
END $shape$;

CREATE TEMP TABLE _0043_company_ids (
  id uuid PRIMARY KEY
) ON COMMIT DROP;

DO $collect$
BEGIN
  IF to_regclass('public.user_company_memberships') IS NOT NULL THEN
    EXECUTE 'INSERT INTO pg_temp._0043_company_ids (id)
             SELECT DISTINCT company_id FROM public.user_company_memberships
             WHERE company_id IS NOT NULL ON CONFLICT DO NOTHING';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'company_id'
  ) THEN
    EXECUTE 'INSERT INTO pg_temp._0043_company_ids (id)
             SELECT DISTINCT company_id FROM public.users
             WHERE company_id IS NOT NULL ON CONFLICT DO NOTHING';
  END IF;

  IF to_regclass('public.company_invitations') IS NOT NULL THEN
    EXECUTE 'INSERT INTO pg_temp._0043_company_ids (id)
             SELECT DISTINCT company_id FROM public.company_invitations
             WHERE company_id IS NOT NULL ON CONFLICT DO NOTHING';
  END IF;

  IF to_regclass('public.company_role_changes') IS NOT NULL THEN
    EXECUTE 'INSERT INTO pg_temp._0043_company_ids (id)
             SELECT DISTINCT company_id FROM public.company_role_changes
             WHERE company_id IS NOT NULL ON CONFLICT DO NOTHING';
  END IF;
END $collect$;

DO $names$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'company'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'company_id'
  ) THEN
    INSERT INTO public.companies (id, name)
    SELECT ids.id,
           COALESCE(MAX(NULLIF(BTRIM(u.company), '')), 'Company ' || LEFT(ids.id::text, 8))
    FROM pg_temp._0043_company_ids ids
    LEFT JOIN public.users u ON u.company_id = ids.id
    GROUP BY ids.id
    ON CONFLICT (id) DO NOTHING;
  ELSE
    INSERT INTO public.companies (id, name)
    SELECT id, 'Company ' || LEFT(id::text, 8)
    FROM pg_temp._0043_company_ids
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $names$;

DO $foreign_keys$
BEGIN
  IF to_regclass('public.user_company_memberships') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conrelid = 'public.user_company_memberships'::regclass
         AND conname = 'user_company_memberships_company_registry_fk'
     ) THEN
    ALTER TABLE public.user_company_memberships
      ADD CONSTRAINT user_company_memberships_company_registry_fk
      FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE RESTRICT;
  END IF;

  IF to_regclass('public.company_invitations') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conrelid = 'public.company_invitations'::regclass
         AND conname = 'company_invitations_company_registry_fk'
     ) THEN
    ALTER TABLE public.company_invitations
      ADD CONSTRAINT company_invitations_company_registry_fk
      FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE RESTRICT;
  END IF;

  IF to_regclass('public.company_role_changes') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conrelid = 'public.company_role_changes'::regclass
         AND conname = 'company_role_changes_company_registry_fk'
     ) THEN
    ALTER TABLE public.company_role_changes
      ADD CONSTRAINT company_role_changes_company_registry_fk
      FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE RESTRICT;
  END IF;
END $foreign_keys$;

DO $rls$
DECLARE
  migration_role text := current_user;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'desk_app' AND NOT rolsuper AND NOT rolbypassrls
  ) THEN
    RAISE EXCEPTION 'Migration 0043 requires restricted desk_app role';
  END IF;

  GRANT USAGE ON SCHEMA public TO desk_app;

  ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS companies_tenant_boundary ON public.companies;
  CREATE POLICY companies_tenant_boundary ON public.companies
    FOR SELECT TO desk_app
    USING (id = NULLIF(current_setting('app.company_id', true), '')::uuid);
  GRANT SELECT ON public.companies TO desk_app;

  IF migration_role <> 'desk_app' THEN
    DROP POLICY IF EXISTS companies_migration_role_access ON public.companies;
    EXECUTE format(
      'CREATE POLICY companies_migration_role_access ON public.companies FOR ALL TO %I USING (true) WITH CHECK (true)',
      migration_role
    );
  END IF;

  IF to_regclass('public.company_invitations') IS NOT NULL THEN
    ALTER TABLE public.company_invitations ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS company_invitations_tenant_boundary ON public.company_invitations;
    CREATE POLICY company_invitations_tenant_boundary ON public.company_invitations
      FOR ALL TO desk_app
      USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid)
      WITH CHECK (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_invitations TO desk_app;
    IF migration_role <> 'desk_app' THEN
      DROP POLICY IF EXISTS company_invitations_migration_role_access ON public.company_invitations;
      EXECUTE format(
        'CREATE POLICY company_invitations_migration_role_access ON public.company_invitations FOR ALL TO %I USING (true) WITH CHECK (true)',
        migration_role
      );
    END IF;
  END IF;

  IF to_regclass('public.company_role_changes') IS NOT NULL THEN
    ALTER TABLE public.company_role_changes ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS company_role_changes_tenant_boundary ON public.company_role_changes;
    DROP POLICY IF EXISTS company_role_changes_tenant_insert ON public.company_role_changes;
    CREATE POLICY company_role_changes_tenant_boundary ON public.company_role_changes
      FOR SELECT TO desk_app
      USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);
    CREATE POLICY company_role_changes_tenant_insert ON public.company_role_changes
      FOR INSERT TO desk_app
      WITH CHECK (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);
    REVOKE UPDATE, DELETE, TRUNCATE ON public.company_role_changes FROM desk_app;
    GRANT SELECT, INSERT ON public.company_role_changes TO desk_app;
    GRANT USAGE, SELECT ON SEQUENCE public.company_role_changes_id_seq TO desk_app;
    IF migration_role <> 'desk_app' THEN
      DROP POLICY IF EXISTS company_role_changes_migration_role_access ON public.company_role_changes;
      EXECUTE format(
        'CREATE POLICY company_role_changes_migration_role_access ON public.company_role_changes FOR ALL TO %I USING (true) WITH CHECK (true)',
        migration_role
      );
    END IF;

    -- RLS limits desk_app to scoped reads/appends; the trigger also protects the
    -- audit history from UPDATE/DELETE/TRUNCATE by the legacy app DB role.
    CREATE OR REPLACE FUNCTION public.reject_company_role_change_mutation()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $function$
    BEGIN
      RAISE EXCEPTION 'company_role_changes is append-only'
        USING ERRCODE = '42501';
      RETURN NULL;
    END;
    $function$;

    DROP TRIGGER IF EXISTS company_role_changes_append_only_row ON public.company_role_changes;
    CREATE TRIGGER company_role_changes_append_only_row
      BEFORE UPDATE OR DELETE ON public.company_role_changes
      FOR EACH ROW EXECUTE FUNCTION public.reject_company_role_change_mutation();

    DROP TRIGGER IF EXISTS company_role_changes_append_only_truncate ON public.company_role_changes;
    CREATE TRIGGER company_role_changes_append_only_truncate
      BEFORE TRUNCATE ON public.company_role_changes
      FOR EACH STATEMENT EXECUTE FUNCTION public.reject_company_role_change_mutation();
  END IF;
END $rls$;

COMMIT;
