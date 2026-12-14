-- #629: activate existing 0014 field-work tables for the single business workflow.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Job visits require restricted desk_app';
 END IF;
END $guard$;
-- Do not guess the ownership or repair invalid historical scheduling records.
DO $constraints$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.visits'::regclass AND conname='visits_positive_interval_chk') THEN
  ALTER TABLE public.visits ADD CONSTRAINT visits_positive_interval_chk CHECK(scheduled_end>scheduled_start);
 END IF;
END $constraints$;
CREATE INDEX IF NOT EXISTS visits_company_job_idx ON public.visits(company_id,work_order_id);
-- Narrow same-tenant staff lookup; never grant the business role access to users/passwords.
-- SHARE locks prevent membership removal or account suspension during the assignment transaction.
CREATE OR REPLACE FUNCTION public.business_staff_is_active(p_company uuid,p_user uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_company IS NULL OR p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid THEN
  RETURN false;
 END IF;
 PERFORM 1 FROM public.user_company_memberships m JOIN public.users u ON u.id=m.user_id
 WHERE m.company_id=p_company AND m.user_id=p_user::text AND u.is_active IS TRUE AND u.is_deleted IS FALSE
 FOR SHARE OF m,u;
 RETURN FOUND;
END $fn$;
REVOKE ALL ON FUNCTION public.business_staff_is_active(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_staff_is_active(uuid,uuid) TO desk_app;
DO $rls$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['visits','visit_checklist_items','job_signoffs'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_tenant_boundary',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO desk_app USING (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid) WITH CHECK (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid)',t||'_tenant_boundary',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,desk_app',t);
  EXECUTE format('GRANT SELECT ON public.%I TO desk_app',t);
 END LOOP;
 GRANT INSERT,UPDATE ON public.visits TO desk_app;
END $rls$;
-- Keep the job lock ahead of visit writes. Direct restricted SQL must also
-- respect the parent state and tenant; the service takes this lock first.
CREATE OR REPLACE FUNCTION public.guard_business_visit() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE parent_status text;
BEGIN
 IF TG_OP='UPDATE' AND (NEW.id,NEW.company_id,NEW.work_order_id) IS DISTINCT FROM (OLD.id,OLD.company_id,OLD.work_order_id) THEN
  RAISE EXCEPTION 'Visit identity is immutable' USING ERRCODE='23514';
 END IF;
 SELECT status INTO parent_status FROM public.work_orders WHERE company_id=NEW.company_id AND id=NEW.work_order_id FOR UPDATE;
 IF NOT FOUND OR parent_status IN ('completed','cancelled') THEN
  RAISE EXCEPTION 'Visit requires an open job' USING ERRCODE='23514';
 END IF;
 IF TG_OP='INSERT' AND NEW.status<>'scheduled' THEN
  RAISE EXCEPTION 'New visit must be scheduled' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status IN ('completed','cancelled') THEN
   RAISE EXCEPTION 'Closed visit is immutable' USING ERRCODE='23514';
  END IF;
  IF OLD.status<>NEW.status AND NOT (
   (OLD.status='scheduled' AND NEW.status IN ('arrived','cancelled')) OR
   (OLD.status='arrived' AND NEW.status IN ('in_progress','cancelled')) OR
   (OLD.status='in_progress' AND NEW.status IN ('completed','cancelled'))
  ) THEN RAISE EXCEPTION 'Invalid visit transition' USING ERRCODE='23514'; END IF;
  IF OLD.assigned_user_id IS DISTINCT FROM NEW.assigned_user_id AND OLD.status<>'scheduled' THEN
   RAISE EXCEPTION 'Only scheduled visits may be reassigned' USING ERRCODE='23514';
  END IF;
 END IF;
 IF current_user='desk_app' AND NEW.assigned_user_id IS NOT NULL AND NEW.status NOT IN ('cancelled','completed')
  AND NOT public.business_staff_is_active(NEW.company_id,NEW.assigned_user_id) THEN
  RAISE EXCEPTION 'Active staff membership required' USING ERRCODE='23514';
 END IF;
 IF NEW.status IN ('arrived','in_progress','completed') AND NEW.assigned_user_id IS NULL THEN
  RAISE EXCEPTION 'Staff assignment required' USING ERRCODE='23514';
 END IF;
 IF NEW.status='completed' AND (NEW.completed_at IS NULL OR (
  nullif(btrim(NEW.tech_notes),'') IS NULL AND NOT EXISTS (
   SELECT 1 FROM public.job_signoffs s WHERE s.company_id=NEW.company_id AND s.visit_id=NEW.id AND nullif(btrim(s.signer_name),'') IS NOT NULL
  ))) THEN RAISE EXCEPTION 'Completion evidence required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS business_visit_guard ON public.visits;
CREATE TRIGGER business_visit_guard BEFORE INSERT OR UPDATE ON public.visits FOR EACH ROW EXECUTE FUNCTION public.guard_business_visit();
-- Invoice creation trusts completed jobs; refuse a direct status update that
-- skips completion. In this MVP all checklist rows except optional must have
-- disposition ok or monitor; fix_now/refer/unset remain outstanding.
CREATE OR REPLACE FUNCTION public.guard_business_job_completion() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status='completed' THEN RAISE EXCEPTION 'New job cannot be completed' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.status IN ('completed','cancelled') AND NEW.status<>OLD.status THEN
  RAISE EXCEPTION 'Closed job cannot reopen' USING ERRCODE='23514';
 END IF;
 IF NEW.status='completed' AND OLD.status<>'completed' THEN
  IF OLD.status<>'in_progress' OR NEW.completed_at IS NULL OR
   NOT EXISTS (SELECT 1 FROM public.visits v WHERE v.company_id=NEW.company_id AND v.work_order_id=NEW.id AND v.status='completed') OR
   EXISTS (SELECT 1 FROM public.visits v WHERE v.company_id=NEW.company_id AND v.work_order_id=NEW.id AND v.status NOT IN ('completed','cancelled')) OR
   EXISTS (SELECT 1 FROM public.visits v WHERE v.company_id=NEW.company_id AND v.work_order_id=NEW.id AND v.status='completed'
    AND nullif(btrim(v.tech_notes),'') IS NULL AND NOT EXISTS (SELECT 1 FROM public.job_signoffs s WHERE s.company_id=v.company_id AND s.visit_id=v.id AND nullif(btrim(s.signer_name),'') IS NOT NULL)) OR
   EXISTS (SELECT 1 FROM public.visit_checklist_items c JOIN public.visits v ON v.company_id=c.company_id AND v.id=c.visit_id
    WHERE v.company_id=NEW.company_id AND v.work_order_id=NEW.id AND v.status<>'cancelled'
     AND (c.disposition IS NULL OR c.disposition NOT IN ('ok','monitor','optional'))) THEN
   RAISE EXCEPTION 'Job completion criteria outstanding' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS business_job_completion_guard ON public.work_orders;
CREATE TRIGGER business_job_completion_guard BEFORE INSERT OR UPDATE ON public.work_orders FOR EACH ROW EXECUTE FUNCTION public.guard_business_job_completion();
COMMIT;
