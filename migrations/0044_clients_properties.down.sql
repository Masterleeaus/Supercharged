-- ============================================================
-- Rollback for 0044_clients_properties.sql.
--
-- Customer and property records are durable business data. Retain both tables,
-- their rows and their company/parent foreign keys. Remove this migration's policies and restricted-role grants,
-- but keep RLS enabled: absent an applicable policy, non-owner access fails closed.
-- ============================================================

BEGIN;

DO $rollback$
BEGIN
  IF to_regclass('public.clients') IS NOT NULL THEN
    DROP POLICY IF EXISTS clients_tenant_boundary ON public.clients;
    DROP POLICY IF EXISTS clients_app_role_access ON public.clients;
    ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
    REVOKE SELECT, INSERT, UPDATE, DELETE ON public.clients FROM desk_app;
  END IF;

  IF to_regclass('public.properties') IS NOT NULL THEN
    DROP POLICY IF EXISTS properties_tenant_boundary ON public.properties;
    DROP POLICY IF EXISTS properties_app_role_access ON public.properties;
    ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
    REVOKE SELECT, INSERT, UPDATE, DELETE ON public.properties FROM desk_app;
  END IF;
END $rollback$;

COMMIT;
