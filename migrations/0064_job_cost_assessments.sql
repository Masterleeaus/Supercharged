-- #878: owner-entered ex-tax cost evidence on the canonical work order.
BEGIN;
DO $role$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Job cost assessments require restricted desk_app';
 END IF;
END $role$;
CREATE TABLE IF NOT EXISTS public.job_cost_assessments (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 work_order_id uuid NOT NULL,
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 estimated_labour_cents integer CHECK(estimated_labour_cents>=0),
 estimated_materials_cents integer CHECK(estimated_materials_cents>=0),
 estimated_equipment_cents integer CHECK(estimated_equipment_cents>=0),
 estimated_transport_cents integer CHECK(estimated_transport_cents>=0),
 estimated_overhead_cents integer CHECK(estimated_overhead_cents>=0),
 estimated_other_cents integer CHECK(estimated_other_cents>=0),
 actual_labour_cents integer CHECK(actual_labour_cents>=0),
 actual_materials_cents integer CHECK(actual_materials_cents>=0),
 actual_equipment_cents integer CHECK(actual_equipment_cents>=0),
 actual_transport_cents integer CHECK(actual_transport_cents>=0),
 actual_overhead_cents integer CHECK(actual_overhead_cents>=0),
 actual_other_cents integer CHECK(actual_other_cents>=0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,work_order_id),
 FOREIGN KEY(company_id,work_order_id) REFERENCES public.work_orders(company_id,id) ON DELETE RESTRICT,
 CHECK(COALESCE(estimated_labour_cents,0)::bigint+COALESCE(estimated_materials_cents,0)::bigint+COALESCE(estimated_equipment_cents,0)::bigint+COALESCE(estimated_transport_cents,0)::bigint+COALESCE(estimated_overhead_cents,0)::bigint+COALESCE(estimated_other_cents,0)::bigint<=2147483647),
 CHECK(COALESCE(actual_labour_cents,0)::bigint+COALESCE(actual_materials_cents,0)::bigint+COALESCE(actual_equipment_cents,0)::bigint+COALESCE(actual_transport_cents,0)::bigint+COALESCE(actual_overhead_cents,0)::bigint+COALESCE(actual_other_cents,0)::bigint<=2147483647)
);
ALTER TABLE public.job_cost_assessments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS job_cost_assessments_tenant_boundary ON public.job_cost_assessments;
CREATE POLICY job_cost_assessments_tenant_boundary ON public.job_cost_assessments FOR ALL TO desk_app
 USING(company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK(company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.job_cost_assessments FROM PUBLIC,desk_app;
GRANT SELECT,INSERT,UPDATE ON public.job_cost_assessments TO desk_app;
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
