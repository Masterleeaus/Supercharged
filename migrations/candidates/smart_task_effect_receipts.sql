-- #613 candidate only. Register with Smart Task definitions and claims after
-- shared migration registry coordination. Receipt is not a second task store.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Smart Task effects require restricted desk_app';
 END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.smart_task_effect_receipts (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 effect text NOT NULL CHECK(effect='overdue_invoice_review'),
 review_day date NOT NULL,
 staff_task_id uuid NOT NULL,
 actor_user_id varchar NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 run_key text NOT NULL CHECK(run_key ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,effect,review_day),
 UNIQUE(company_id,staff_task_id),
 FOREIGN KEY(company_id,staff_task_id) REFERENCES public.staff_tasks(company_id,id) ON DELETE RESTRICT
);
ALTER TABLE public.smart_task_effect_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smart_task_effect_receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS smart_task_effect_receipts_read ON public.smart_task_effect_receipts;
CREATE POLICY smart_task_effect_receipts_read ON public.smart_task_effect_receipts FOR SELECT TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid);
DROP POLICY IF EXISTS smart_task_effect_receipts_insert ON public.smart_task_effect_receipts;
CREATE POLICY smart_task_effect_receipts_insert ON public.smart_task_effect_receipts FOR INSERT TO desk_app
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid
   AND coalesce(public.business_actor_role(company_id,actor_user_id),'') IN ('owner','admin')
   AND review_day=(now() AT TIME ZONE 'UTC')::date);
REVOKE ALL ON public.smart_task_effect_receipts FROM PUBLIC,desk_app;
GRANT SELECT ON public.smart_task_effect_receipts TO desk_app;
GRANT INSERT(company_id,effect,review_day,staff_task_id,actor_user_id,run_key) ON public.smart_task_effect_receipts TO desk_app;
COMMIT;
