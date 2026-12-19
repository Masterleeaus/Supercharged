-- #1156 candidate only. Reconcile migration ownership, privileges and registration before activation.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Procurement requires restricted desk_app';
 END IF;
END $guard$;
DO $scope$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['inventory_items','job_material_lines','purchase_orders','supplier_bills'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS procurement_scope ON public.%I',t);
  EXECUTE format('DROP POLICY IF EXISTS procurement_fence ON public.%I',t);
  EXECUTE format('CREATE POLICY procurement_scope ON public.%I TO desk_app USING (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid) WITH CHECK (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid)',t);
  EXECUTE format('CREATE POLICY procurement_fence ON public.%I AS RESTRICTIVE TO desk_app USING (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid) WITH CHECK (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid)',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO desk_app',t);
 END LOOP;
END $scope$;
CREATE OR REPLACE FUNCTION public.business_append_procurement_audit(p_company uuid,p_actor text,p_action text,p_resource uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE resource_type text; found_record boolean;
BEGIN
 IF COALESCE(public.business_actor_role(p_company,p_actor),'') NOT IN ('owner','admin') THEN
  RAISE EXCEPTION 'Procurement action denied' USING ERRCODE='42501';
 END IF;
 resource_type:=CASE
  WHEN p_action IN ('inventory.create','inventory.count') THEN 'inventory_items'
  WHEN p_action IN ('job_material.create','job_material.status') THEN 'job_material_lines'
  WHEN p_action IN ('purchase_order.draft','purchase_order.cancel_draft') THEN 'purchase_orders'
  WHEN p_action='supplier_bill.record' THEN 'supplier_bills' ELSE NULL END;
 IF resource_type IS NULL OR p_resource IS NULL THEN RAISE EXCEPTION 'Invalid procurement audit' USING ERRCODE='23514'; END IF;
 EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE company_id=$1 AND id=$2)',resource_type) INTO found_record USING p_company,p_resource;
 IF NOT found_record THEN RAISE EXCEPTION 'Procurement resource not found' USING ERRCODE='42501'; END IF;
 INSERT INTO public.audit_logs(company_id,user_id,action,resource_type,resource_id,metadata,severity)
 VALUES(p_company,p_actor,'business.'||p_action,resource_type,p_resource::text,'{}'::jsonb,'info');
END $fn$;
REVOKE ALL ON FUNCTION public.business_append_procurement_audit(uuid,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_append_procurement_audit(uuid,text,text,uuid) TO desk_app;
COMMIT;
