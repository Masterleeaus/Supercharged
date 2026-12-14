-- #629: current company authority and transactional business audit receipts.
-- This is the application server's trusted actor boundary, not a public SQL API.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Business API requires restricted desk_app';
 END IF;
 IF to_regclass('public.audit_logs') IS NULL THEN
  RAISE EXCEPTION 'Business API requires canonical audit_logs';
 END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.business_actor_role(p_company uuid,p_actor text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE result text;
BEGIN
 IF p_company IS NULL OR p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid
    OR p_actor IS NULL OR length(p_actor) NOT BETWEEN 1 AND 255 THEN RETURN NULL; END IF;
 SELECT m.role INTO result FROM public.user_company_memberships m
 JOIN public.users u ON u.id=m.user_id
 WHERE m.company_id=p_company AND m.user_id=p_actor
   AND u.is_active IS TRUE AND u.is_deleted IS FALSE
 FOR SHARE OF m,u;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.business_actor_role(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_actor_role(uuid,text) TO desk_app;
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
-- Assignment-compatible staff directory; no direct users-table privileges.
CREATE OR REPLACE FUNCTION public.business_list_staff(p_company uuid,p_actor text,p_search text,p_limit integer,p_offset integer)
RETURNS TABLE(id text,name text,"companyId" uuid,role text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF COALESCE(public.business_actor_role(p_company,p_actor),'') NOT IN ('owner','admin') THEN
  RAISE EXCEPTION 'Business staff directory denied' USING ERRCODE='42501';
 END IF;
 IF p_search IS NULL OR length(p_search)>100 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
  OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN
  RAISE EXCEPTION 'Invalid staff directory query' USING ERRCODE='22023';
 END IF;
 RETURN QUERY
 SELECT u.id::text,u.name::text,m.company_id,m.role::text
 FROM public.user_company_memberships m JOIN public.users u ON u.id=m.user_id
 WHERE m.company_id=p_company AND u.is_active IS TRUE AND u.is_deleted IS FALSE
 AND m.role IN ('owner','admin','member')
 -- Visits currently store canonical UUID staff IDs, not legacy string IDs.
 AND u.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 AND strpos(lower(u.name),lower(p_search))>0
 ORDER BY lower(u.name),u.id LIMIT p_limit OFFSET p_offset;
END $fn$;
REVOKE ALL ON FUNCTION public.business_list_staff(uuid,text,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_list_staff(uuid,text,text,integer,integer) TO desk_app;
COMMIT;
