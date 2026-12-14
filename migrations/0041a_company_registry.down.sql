-- ============================================================
-- Rollback for 0041a_company_registry.sql.
--
-- Company IDs and names are now the canonical identity referenced by auth and
-- business records. Deleting the registry or backfilled rows would destroy
-- identity data, so rollback deliberately retains public.companies and its
-- rows. It removes only this migration's constraints, grants and RLS policies.
-- Re-applying 0043 restores enforcement idempotently.
-- ============================================================

BEGIN;

DO $rollback$
BEGIN
  IF to_regclass('public.user_company_memberships') IS NOT NULL THEN
    ALTER TABLE public.user_company_memberships
      DROP CONSTRAINT IF EXISTS user_company_memberships_company_registry_fk;
  END IF;

  IF to_regclass('public.company_invitations') IS NOT NULL THEN
    ALTER TABLE public.company_invitations
      DROP CONSTRAINT IF EXISTS company_invitations_company_registry_fk;
    DROP POLICY IF EXISTS company_invitations_tenant_boundary ON public.company_invitations;
    DROP POLICY IF EXISTS company_invitations_migration_role_access ON public.company_invitations;
    ALTER TABLE public.company_invitations DISABLE ROW LEVEL SECURITY;
    REVOKE SELECT, INSERT, UPDATE, DELETE ON public.company_invitations FROM desk_app;
  END IF;

  IF to_regclass('public.company_role_changes') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS company_role_changes_append_only_row ON public.company_role_changes;
    DROP TRIGGER IF EXISTS company_role_changes_append_only_truncate ON public.company_role_changes;
    ALTER TABLE public.company_role_changes
      DROP CONSTRAINT IF EXISTS company_role_changes_company_registry_fk;
    DROP POLICY IF EXISTS company_role_changes_tenant_boundary ON public.company_role_changes;
    DROP POLICY IF EXISTS company_role_changes_tenant_insert ON public.company_role_changes;
    DROP POLICY IF EXISTS company_role_changes_migration_role_access ON public.company_role_changes;
    ALTER TABLE public.company_role_changes DISABLE ROW LEVEL SECURITY;
    REVOKE SELECT, INSERT, UPDATE, DELETE ON public.company_role_changes FROM desk_app;
    REVOKE USAGE, SELECT ON SEQUENCE public.company_role_changes_id_seq FROM desk_app;
  END IF;

  IF to_regclass('public.companies') IS NOT NULL THEN
    DROP POLICY IF EXISTS companies_tenant_boundary ON public.companies;
    DROP POLICY IF EXISTS companies_migration_role_access ON public.companies;
    ALTER TABLE public.companies DISABLE ROW LEVEL SECURITY;
    REVOKE SELECT ON public.companies FROM desk_app;
  END IF;
  DROP FUNCTION IF EXISTS public.reject_company_role_change_mutation();
END $rollback$;

COMMIT;
