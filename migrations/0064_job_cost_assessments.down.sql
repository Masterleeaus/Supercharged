-- Roll back the application first. Do not destroy recorded cost evidence.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.job_cost_assessments') IS NOT NULL THEN
  IF EXISTS (SELECT 1 FROM public.job_cost_assessments) THEN
   RAISE EXCEPTION 'Preserve populated job cost assessments; roll forward or export under owner approval';
  END IF;
 END IF;
END $guard$;
DROP TABLE IF EXISTS public.job_cost_assessments;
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
