-- Never erase durable record deduplication evidence.
BEGIN;
SET LOCAL row_security=off;
LOCK TABLE public.smart_task_record_effect_receipts IN ACCESS EXCLUSIVE MODE;
DO $guard$ BEGIN
 IF EXISTS (SELECT 1 FROM public.smart_task_record_effect_receipts) THEN
  RAISE EXCEPTION 'Cannot remove nonempty Smart Task record effect receipts' USING ERRCODE='55000';
 END IF;
END $guard$;
DROP TABLE public.smart_task_record_effect_receipts;
DROP POLICY IF EXISTS staff_tasks_overdue_effect_read ON public.staff_tasks;
CREATE POLICY staff_tasks_overdue_effect_read ON public.staff_tasks FOR SELECT TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid AND kind='staff' AND title='Overdue invoices to review');
DROP POLICY IF EXISTS staff_tasks_overdue_effect_insert ON public.staff_tasks;
CREATE POLICY staff_tasks_overdue_effect_insert ON public.staff_tasks FOR INSERT TO desk_app
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid AND kind='staff' AND title='Overdue invoices to review');
COMMIT;
