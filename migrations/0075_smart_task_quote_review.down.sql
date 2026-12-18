-- Never erase durable quote review deduplication evidence.
BEGIN;
SET LOCAL row_security=off;
LOCK TABLE public.smart_task_effect_receipts IN ACCESS EXCLUSIVE MODE;
DO $guard$ BEGIN
 IF EXISTS (SELECT 1 FROM public.smart_task_effect_receipts WHERE effect='quote_follow_up_review') THEN
  RAISE EXCEPTION 'Cannot remove nonempty quote follow-up review receipts' USING ERRCODE='55000';
 END IF;
END $guard$;
ALTER TABLE public.smart_task_effect_receipts DROP CONSTRAINT IF EXISTS smart_task_effect_receipts_effect_check;
ALTER TABLE public.smart_task_effect_receipts ADD CONSTRAINT smart_task_effect_receipts_effect_check CHECK(effect='overdue_invoice_review');
DROP POLICY IF EXISTS staff_tasks_overdue_effect_read ON public.staff_tasks;
CREATE POLICY staff_tasks_overdue_effect_read ON public.staff_tasks FOR SELECT TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid AND kind='staff'
  AND title IN ('Overdue invoices to review','Completed visit to review','Completed job missing invoice'));
DROP POLICY IF EXISTS staff_tasks_overdue_effect_insert ON public.staff_tasks;
CREATE POLICY staff_tasks_overdue_effect_insert ON public.staff_tasks FOR INSERT TO desk_app
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid AND kind='staff'
  AND title IN ('Overdue invoices to review','Completed visit to review','Completed job missing invoice'));
COMMIT;
