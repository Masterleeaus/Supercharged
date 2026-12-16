-- #706/#631: verified human-reviewed credential evidence in the existing Workforce module.
BEGIN;
DO $role$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Workforce competency requires restricted desk_app';
 END IF;
END $role$;
CREATE TABLE IF NOT EXISTS public.workforce_job_requirements (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 work_order_id uuid NOT NULL,
 skill_code text NOT NULL CHECK(skill_code ~ '^[a-z][a-z0-9_-]{0,63}$'),
 required boolean NOT NULL DEFAULT true,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,work_order_id,skill_code),
 FOREIGN KEY(company_id,work_order_id) REFERENCES public.work_orders(company_id,id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS public.workforce_staff_credentials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 staff_user_id uuid NOT NULL,
 skill_code text NOT NULL CHECK(skill_code ~ '^[a-z][a-z0-9_-]{0,63}$'),
 evidence_ref text NOT NULL CHECK(length(btrim(evidence_ref)) BETWEEN 1 AND 200),
 verified_by text NOT NULL CHECK(length(verified_by) BETWEEN 1 AND 255 AND verified_by<>staff_user_id::text),
 verified_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 revoked_by text,
 UNIQUE(company_id,staff_user_id,skill_code,evidence_ref),
 CHECK(expires_at>verified_at),
 CHECK((revoked_at IS NULL AND revoked_by IS NULL) OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL AND revoked_at>=verified_at AND length(revoked_by) BETWEEN 1 AND 255))
);
CREATE INDEX IF NOT EXISTS workforce_staff_credentials_lookup ON public.workforce_staff_credentials(company_id,staff_user_id,skill_code,expires_at) WHERE revoked_at IS NULL;
DO $rls$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['workforce_job_requirements','workforce_staff_credentials'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_tenant_boundary',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO desk_app USING(company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid) WITH CHECK(company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid)',t||'_tenant_boundary',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,desk_app',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO desk_app',t);
 END LOOP;
END $rls$;
-- Requirements may be configured before dispatch, not retroactively applied to
-- active assignments. The same parent lock serializes configuration/dispatch.
CREATE OR REPLACE FUNCTION public.guard_workforce_job_requirement() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE state text;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF (NEW.company_id,NEW.work_order_id,NEW.skill_code) IS DISTINCT FROM (OLD.company_id,OLD.work_order_id,OLD.skill_code) OR NEW.version<>OLD.version+1 THEN
   RAISE EXCEPTION 'Invalid job requirement revision' USING ERRCODE='23514';
  END IF;
 ELSIF NEW.version<>1 THEN RAISE EXCEPTION 'Invalid initial requirement revision' USING ERRCODE='23514';
 END IF;
 SELECT status INTO state FROM public.work_orders WHERE company_id=NEW.company_id AND id=NEW.work_order_id FOR UPDATE;
 IF NOT FOUND OR state<>'draft' OR EXISTS(SELECT 1 FROM public.visits WHERE company_id=NEW.company_id AND work_order_id=NEW.work_order_id AND assigned_user_id IS NOT NULL AND status NOT IN ('completed','cancelled')) THEN
  RAISE EXCEPTION 'Configure competency before assignment' USING ERRCODE='23514';
 END IF;
 IF TG_OP='INSERT' AND (SELECT count(*) FROM public.workforce_job_requirements WHERE company_id=NEW.company_id AND work_order_id=NEW.work_order_id)>=64 THEN
  RAISE EXCEPTION 'Job requirement inventory is full' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS workforce_job_requirement_guard ON public.workforce_job_requirements;
CREATE TRIGGER workforce_job_requirement_guard BEFORE INSERT OR UPDATE ON public.workforce_job_requirements FOR EACH ROW EXECUTE FUNCTION public.guard_workforce_job_requirement();
-- Only the reviewer attestation creates a credential. Issuance is immutable;
-- revocation is one-way. The actor's current role is checked by existing authority.
CREATE OR REPLACE FUNCTION public.guard_workforce_staff_credential() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.revoked_at IS NOT NULL OR NEW.revoked_by IS NOT NULL OR NEW.verified_at<>now() OR NEW.expires_at<=clock_timestamp() OR
     NOT public.business_staff_is_active(NEW.company_id,NEW.staff_user_id) OR
     COALESCE(public.business_actor_role(NEW.company_id,NEW.verified_by),'') NOT IN ('owner','admin') THEN
   RAISE EXCEPTION 'Credential verification denied' USING ERRCODE='23514';
  END IF;
 ELSE
  IF (NEW.id,NEW.company_id,NEW.staff_user_id,NEW.skill_code,NEW.evidence_ref,NEW.verified_by,NEW.verified_at,NEW.expires_at) IS DISTINCT FROM
     (OLD.id,OLD.company_id,OLD.staff_user_id,OLD.skill_code,OLD.evidence_ref,OLD.verified_by,OLD.verified_at,OLD.expires_at) OR
     OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS DISTINCT FROM now() OR
     COALESCE(public.business_actor_role(NEW.company_id,NEW.revoked_by),'') NOT IN ('owner','admin') THEN
   RAISE EXCEPTION 'Credential revocation denied' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS workforce_staff_credential_guard ON public.workforce_staff_credentials;
CREATE TRIGGER workforce_staff_credential_guard BEFORE INSERT OR UPDATE ON public.workforce_staff_credentials FOR EACH ROW EXECUTE FUNCTION public.guard_workforce_staff_credential();
-- Native visit write boundary (all existing writers, including booking).
-- Lock parent first, then matching valid evidence. Revocation must wait for
-- the check to commit; arrival/start recheck current evidence. No automatic
-- cancellation or change to completed historical records.
CREATE OR REPLACE FUNCTION public.guard_workforce_visit_competency() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE req record;
BEGIN
 IF NEW.assigned_user_id IS NULL OR NEW.status IN ('completed','cancelled') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.assigned_user_id,NEW.status,NEW.scheduled_start,NEW.scheduled_end) IS NOT DISTINCT FROM (OLD.assigned_user_id,OLD.status,OLD.scheduled_start,OLD.scheduled_end) THEN RETURN NEW; END IF;
 END IF;
 PERFORM 1 FROM public.work_orders WHERE company_id=NEW.company_id AND id=NEW.work_order_id FOR UPDATE;
 FOR req IN SELECT skill_code FROM public.workforce_job_requirements WHERE company_id=NEW.company_id AND work_order_id=NEW.work_order_id AND required ORDER BY skill_code LOOP
  PERFORM 1 FROM public.workforce_staff_credentials WHERE company_id=NEW.company_id AND staff_user_id=NEW.assigned_user_id AND skill_code=req.skill_code AND revoked_at IS NULL AND verified_at<=clock_timestamp() AND expires_at>greatest(clock_timestamp(),NEW.scheduled_end) ORDER BY id LIMIT 1 FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verified competency required for assignment or visit start' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS zz_workforce_visit_competency_guard ON public.visits;
CREATE TRIGGER zz_workforce_visit_competency_guard BEFORE INSERT OR UPDATE ON public.visits FOR EACH ROW EXECUTE FUNCTION public.guard_workforce_visit_competency();
CREATE OR REPLACE FUNCTION public.business_append_audit(p_company uuid,p_actor text,p_action text,p_resource uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor_role text; resource_type text;
BEGIN
 actor_role:=public.business_actor_role(p_company,p_actor);
 IF actor_role IS NULL OR actor_role NOT IN ('owner','admin') THEN
  RAISE EXCEPTION 'Business action denied' USING ERRCODE='42501';
 END IF;
 resource_type:=CASE p_action
  WHEN 'business.service.create' THEN 'business_service'
  WHEN 'business.service.replace' THEN 'business_service'
  WHEN 'business.quote.create' THEN 'estimate'
  WHEN 'business.quote.transition' THEN 'estimate'
  WHEN 'business.job.create' THEN 'work_order'
  WHEN 'business.job.transition' THEN 'work_order'
  WHEN 'business.job.cost_assessment' THEN 'work_order'
  WHEN 'business.job.competency_requirement' THEN 'work_order'
  WHEN 'business.credential.issue' THEN 'staff_credential'
  WHEN 'business.credential.revoke' THEN 'staff_credential'
  WHEN 'business.visit.create' THEN 'visit'
  WHEN 'business.visit.assign' THEN 'visit'
  WHEN 'business.visit.transition' THEN 'visit'
  WHEN 'business.invoice.create' THEN 'service_invoice'
  WHEN 'business.invoice.transition' THEN 'service_invoice'
  WHEN 'business.payment.record' THEN 'service_invoice_payment'
  ELSE NULL END;
 IF resource_type IS NULL OR p_resource IS NULL THEN
  RAISE EXCEPTION 'Invalid business audit receipt' USING ERRCODE='23514';
 END IF;
 INSERT INTO public.audit_logs(company_id,user_id,action,resource_type,resource_id,metadata,severity)
 VALUES(p_company,p_actor,p_action,resource_type,p_resource::text,'{}'::jsonb,'info');
END $fn$;
REVOKE ALL ON FUNCTION public.business_append_audit(uuid,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_append_audit(uuid,text,text,uuid) TO desk_app;
COMMIT;
