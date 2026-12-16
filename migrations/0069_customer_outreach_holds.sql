-- #801: read the existing complaint authority without exposing complaint details or granting a new writer.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) OR
    to_regclass('public.complaints') IS NULL OR to_regprocedure('public.business_actor_role(uuid,text)') IS NULL THEN
  RAISE EXCEPTION 'Customer outreach hold requires canonical complaint and membership authority';
 END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.business_customer_outreach_hold(p_company uuid,p_actor text,p_client uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_company IS NULL OR p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid OR
    p_client IS NULL OR coalesce(public.business_actor_role(p_company,p_actor),'') NOT IN ('owner','admin') OR
    NOT EXISTS(SELECT 1 FROM public.clients c WHERE c.company_id=p_company AND c.id=p_client) THEN RETURN NULL; END IF;
 -- A complaint can link directly, by the canonical job, or by the customer's property.
 -- Any matching unresolved link holds outreach even if another link disagrees.
 RETURN EXISTS(
  SELECT 1 FROM public.complaints x
  LEFT JOIN public.work_orders w ON w.company_id=x.company_id AND w.id=x.work_order_id
  LEFT JOIN public.properties p ON p.company_id=x.company_id AND p.id=x.property_id
  WHERE x.company_id=p_company AND x.status IS DISTINCT FROM 'resolved' AND x.status IS DISTINCT FROM 'closed'
    AND (x.client_id=p_client OR w.client_id=p_client OR p.client_id=p_client)
 );
END $fn$;
REVOKE ALL ON FUNCTION public.business_customer_outreach_hold(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_customer_outreach_hold(uuid,text,uuid) TO desk_app;
COMMIT;
