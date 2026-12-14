-- ============================================================
-- Rollback for 0040_backfill_user_company_memberships.sql.
--
-- Company IDs and names are now canonical identity data and may be referenced by
-- later auth/business records. Retain companies and all backfilled membership rows.
-- Remove only the FK and RLS/grants introduced by 0040.
-- ============================================================

BEGIN;

DO $rollback$
BEGIN
  IF to_regclass('public.user_company_memberships') IS NOT NULL THEN
    ALTER TABLE public.user_company_memberships
      DROP CONSTRAINT IF EXISTS user_company_memberships_company_registry_fk;
  END IF;

  IF to_regclass('public.companies') IS NOT NULL THEN
    DROP POLICY IF EXISTS companies_tenant_boundary ON public.companies;
    ALTER TABLE public.companies DISABLE ROW LEVEL SECURITY;
    REVOKE SELECT ON public.companies FROM desk_app;
  END IF;
END $rollback$;

COMMIT;
