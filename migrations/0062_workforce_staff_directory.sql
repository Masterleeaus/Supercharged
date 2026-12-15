-- #489: canonical staff directory for the Agent Team read tool users.list.
-- Agent calls carry no human actor, so business_list_staff (owner/admin only) cannot serve them, and desk_app
-- has no access to users. This narrow lookup returns only the id and name of active members of the pinned
-- company: never an email, password or any other login field.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Workforce staff directory requires restricted desk_app';
 END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.workforce_list_staff(p_company uuid)
RETURNS TABLE(company_id uuid,id text,name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_company IS NULL OR p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid THEN
  RAISE EXCEPTION 'Workforce staff directory denied' USING ERRCODE='42501';
 END IF;
 RETURN QUERY
 SELECT m.company_id,u.id::text,u.name::text
 FROM public.user_company_memberships m JOIN public.users u ON u.id=m.user_id
 WHERE m.company_id=p_company AND u.is_active IS TRUE AND u.is_deleted IS FALSE
 AND m.role IN ('owner','admin','member')
 -- Same rule as business_list_staff: visits store canonical UUID staff ids, so only those are assignable.
 AND u.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 ORDER BY lower(u.name),u.id;
END $fn$;
REVOKE ALL ON FUNCTION public.workforce_list_staff(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.workforce_list_staff(uuid) TO desk_app;
COMMIT;
