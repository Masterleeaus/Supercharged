-- Preserve commercial records, constraints, and lifecycle protections.
BEGIN;
REVOKE SELECT,INSERT,UPDATE ON public.estimates,public.work_orders FROM desk_app;
DROP POLICY IF EXISTS estimates_tenant_boundary ON public.estimates;
DROP POLICY IF EXISTS work_orders_tenant_boundary ON public.work_orders;
COMMIT;
