-- Retain catalogue rows and integrity constraints on rollback; deny application access.
BEGIN;
REVOKE SELECT, INSERT, UPDATE ON public.business_services FROM desk_app;
DROP POLICY IF EXISTS business_services_tenant_boundary ON public.business_services;
-- RLS deliberately stays enabled; do not expose retained business data.
COMMIT;
