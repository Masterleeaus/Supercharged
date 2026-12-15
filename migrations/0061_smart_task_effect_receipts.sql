-- #613: canonical effect receipts; existing staff task table remains authoritative.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Smart Task effects require restricted desk_app';
 END IF;
 IF current_user='desk_app' OR pg_has_role('desk_app',current_user,'MEMBER') THEN
  RAISE EXCEPTION 'Smart Task effects require a separate legacy application migration role';
 END IF;
 -- 0031 uses the DATABASE_URL role for legacy callers. Do not silently
 -- replace a previously pinned legacy policy with a different login.
 IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.staff_tasks'::regclass
   AND (polname NOT IN ('staff_tasks_effect_legacy_access','staff_tasks_overdue_effect_read','staff_tasks_overdue_effect_insert')
    OR (polname='staff_tasks_effect_legacy_access' AND polroles<>ARRAY[(SELECT oid FROM pg_roles WHERE rolname=current_user)]))) THEN
  RAISE EXCEPTION 'Unexpected staff_tasks policy or legacy migration role';
 END IF;
 -- Existing broader grants (including inherited table grants) need an
 -- explicit compatibility review, not silent privilege expansion.
 IF has_table_privilege('desk_app','public.staff_tasks','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='public.staff_tasks'::regclass
  AND a.attnum>0 AND NOT a.attisdropped
  AND ((a.attname NOT IN ('id','company_id','kind') AND has_column_privilege('desk_app','public.staff_tasks',a.attname,'SELECT'))
   OR (a.attname NOT IN ('company_id','kind','title','description','priority') AND has_column_privilege('desk_app','public.staff_tasks',a.attname,'INSERT'))
   OR has_column_privilege('desk_app','public.staff_tasks',a.attname,'UPDATE,REFERENCES'))) THEN
  RAISE EXCEPTION 'Unexpected broad desk_app staff_tasks privileges';
 END IF;
END $guard$;
-- The existing 0014 staff_tasks table is not in 0031's RLS inventory.
-- Keep the legacy table owner/app-role access while granting only the columns
-- and rows required by this particular effect to the restricted role.
ALTER TABLE public.staff_tasks ENABLE ROW LEVEL SECURITY;
DO $legacy$ BEGIN
 IF current_user <> 'desk_app' THEN
  EXECUTE format('DROP POLICY IF EXISTS staff_tasks_effect_legacy_access ON public.staff_tasks');
  EXECUTE format('CREATE POLICY staff_tasks_effect_legacy_access ON public.staff_tasks FOR ALL TO %I USING (true) WITH CHECK (true)',current_user);
 END IF;
END $legacy$;
DROP POLICY IF EXISTS staff_tasks_overdue_effect_read ON public.staff_tasks;
CREATE POLICY staff_tasks_overdue_effect_read ON public.staff_tasks FOR SELECT TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid
   AND kind='staff' AND title='Overdue invoices to review');
DROP POLICY IF EXISTS staff_tasks_overdue_effect_insert ON public.staff_tasks;
CREATE POLICY staff_tasks_overdue_effect_insert ON public.staff_tasks FOR INSERT TO desk_app
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid
   AND kind='staff' AND title='Overdue invoices to review');
GRANT SELECT(id,company_id,kind) ON public.staff_tasks TO desk_app;
GRANT INSERT(company_id,kind,title,description,priority) ON public.staff_tasks TO desk_app;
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
