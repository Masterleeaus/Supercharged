-- Preserve existing work records and interval integrity. Withdraw this slice's
-- restricted application grants and lifecycle guards; do not drop business data.
BEGIN;
DROP TRIGGER IF EXISTS business_job_completion_guard ON public.work_orders;
DROP TRIGGER IF EXISTS business_visit_guard ON public.visits;
DROP FUNCTION IF EXISTS public.guard_business_job_completion();
DROP FUNCTION IF EXISTS public.guard_business_visit();
DROP FUNCTION IF EXISTS public.business_staff_is_active(uuid,uuid);
REVOKE SELECT,INSERT,UPDATE ON public.visits,public.visit_checklist_items,public.job_signoffs FROM desk_app;
DROP POLICY IF EXISTS visits_tenant_boundary ON public.visits;
DROP POLICY IF EXISTS visit_checklist_items_tenant_boundary ON public.visit_checklist_items;
DROP POLICY IF EXISTS job_signoffs_tenant_boundary ON public.job_signoffs;
COMMIT;
