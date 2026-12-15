-- Fail closed if durable deduplication/audit evidence exists.
BEGIN;
SET LOCAL row_security=off;
LOCK TABLE public.smart_task_effect_receipts IN ACCESS EXCLUSIVE MODE;
DO $guard$ BEGIN
 IF EXISTS (SELECT 1 FROM public.smart_task_effect_receipts) THEN
  RAISE EXCEPTION 'Cannot remove nonempty Smart Task effect receipts' USING ERRCODE='55000';
 END IF;
END $guard$;
DROP TABLE public.smart_task_effect_receipts;
-- Remove only this effect's restricted access. Keep RLS and the legacy
-- application access policy; rollback must not reopen cross-tenant reads.
DROP POLICY IF EXISTS staff_tasks_overdue_effect_read ON public.staff_tasks;
DROP POLICY IF EXISTS staff_tasks_overdue_effect_insert ON public.staff_tasks;
REVOKE SELECT(id,company_id,kind) ON public.staff_tasks FROM desk_app;
REVOKE INSERT(company_id,kind,title,description,priority) ON public.staff_tasks FROM desk_app;
COMMIT;
