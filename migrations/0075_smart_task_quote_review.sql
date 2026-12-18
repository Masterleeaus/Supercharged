-- #613: quote follow-up internal review effect in the existing daily Smart Task receipt subsystem.
-- Same restricted boundary and policy names as 0061/0070; only the effect and title lists widen.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.smart_task_effect_receipts') IS NULL
 OR to_regclass('public.smart_task_record_effect_receipts') IS NULL
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls)
 OR current_user='desk_app' OR pg_has_role('desk_app',current_user,'MEMBER')
 THEN RAISE EXCEPTION 'Quote review effects require the existing restricted Smart Task boundary'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.staff_tasks'::regclass AND polname='staff_tasks_effect_legacy_access' AND polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname=current_user)])
 OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.staff_tasks'::regclass AND polname NOT IN ('staff_tasks_effect_legacy_access','staff_tasks_overdue_effect_read','staff_tasks_overdue_effect_insert'))
 THEN RAISE EXCEPTION 'Unexpected staff task access policy'; END IF;
END $guard$;
ALTER TABLE public.smart_task_effect_receipts DROP CONSTRAINT IF EXISTS smart_task_effect_receipts_effect_check;
ALTER TABLE public.smart_task_effect_receipts ADD CONSTRAINT smart_task_effect_receipts_effect_check
 CHECK(effect IN ('overdue_invoice_review','quote_follow_up_review'));
-- The prior migrations' guards accept exactly these policy names and no extra grants.
DROP POLICY IF EXISTS staff_tasks_overdue_effect_read ON public.staff_tasks;
CREATE POLICY staff_tasks_overdue_effect_read ON public.staff_tasks FOR SELECT TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid AND kind='staff'
  AND title IN ('Overdue invoices to review','Completed visit to review','Completed job missing invoice','Quotes awaiting a customer answer'));
DROP POLICY IF EXISTS staff_tasks_overdue_effect_insert ON public.staff_tasks;
CREATE POLICY staff_tasks_overdue_effect_insert ON public.staff_tasks FOR INSERT TO desk_app
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid AND kind='staff'
  AND title IN ('Overdue invoices to review','Completed visit to review','Completed job missing invoice','Quotes awaiting a customer answer'));
COMMIT;
