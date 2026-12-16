-- #722: record-keyed effects in the same Smart Task receipt subsystem.
-- Keep the 0061 daily receipt contract and existing staff-task policy names intact.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.smart_task_effect_receipts') IS NULL
 OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls)
 OR current_user='desk_app' OR pg_has_role('desk_app',current_user,'MEMBER')
 THEN RAISE EXCEPTION 'Record effects require the existing restricted Smart Task boundary'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.staff_tasks'::regclass AND polname='staff_tasks_effect_legacy_access' AND polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname=current_user)])
 OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.staff_tasks'::regclass AND polname NOT IN ('staff_tasks_effect_legacy_access','staff_tasks_overdue_effect_read','staff_tasks_overdue_effect_insert'))
 THEN RAISE EXCEPTION 'Unexpected staff task access policy'; END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.smart_task_record_effect_receipts (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 effect text NOT NULL CHECK(effect IN ('visit_completed_review','job_missing_invoice_review')),
 record_id uuid NOT NULL,
 staff_task_id uuid NOT NULL,
 actor_user_id varchar NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 run_key text NOT NULL CHECK(run_key ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,effect,record_id),
 UNIQUE(company_id,staff_task_id),
 FOREIGN KEY(company_id,staff_task_id) REFERENCES public.staff_tasks(company_id,id) ON DELETE RESTRICT
);
ALTER TABLE public.smart_task_record_effect_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smart_task_record_effect_receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS smart_task_record_effects_read ON public.smart_task_record_effect_receipts;
CREATE POLICY smart_task_record_effects_read ON public.smart_task_record_effect_receipts FOR SELECT TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid);
DROP POLICY IF EXISTS smart_task_record_effects_insert ON public.smart_task_record_effect_receipts;
CREATE POLICY smart_task_record_effects_insert ON public.smart_task_record_effect_receipts FOR INSERT TO desk_app
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid
  AND coalesce(public.business_actor_role(company_id,actor_user_id),'') IN ('owner','admin')
  AND ((effect='visit_completed_review' AND EXISTS (SELECT 1 FROM public.visits v WHERE v.company_id=smart_task_record_effect_receipts.company_id AND v.id=record_id AND v.status='completed'))
    OR (effect='job_missing_invoice_review' AND EXISTS (SELECT 1 FROM public.work_orders j WHERE j.company_id=smart_task_record_effect_receipts.company_id AND j.id=record_id AND j.status='completed'))));
REVOKE ALL ON public.smart_task_record_effect_receipts FROM PUBLIC,desk_app;
GRANT SELECT ON public.smart_task_record_effect_receipts TO desk_app;
GRANT INSERT(company_id,effect,record_id,staff_task_id,actor_user_id,run_key) ON public.smart_task_record_effect_receipts TO desk_app;
-- The prior migration's guard accepts exactly these names and no extra grants.
DROP POLICY IF EXISTS staff_tasks_overdue_effect_read ON public.staff_tasks;
CREATE POLICY staff_tasks_overdue_effect_read ON public.staff_tasks FOR SELECT TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid AND kind='staff'
  AND title IN ('Overdue invoices to review','Completed visit to review','Completed job missing invoice'));
DROP POLICY IF EXISTS staff_tasks_overdue_effect_insert ON public.staff_tasks;
CREATE POLICY staff_tasks_overdue_effect_insert ON public.staff_tasks FOR INSERT TO desk_app
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid AND kind='staff'
  AND title IN ('Overdue invoices to review','Completed visit to review','Completed job missing invoice'));
COMMIT;
