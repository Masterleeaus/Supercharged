BEGIN;
DROP FUNCTION IF EXISTS public.business_list_staff(uuid,text,text,integer,integer);
DROP FUNCTION IF EXISTS public.business_append_audit(uuid,text,text,uuid);
DROP FUNCTION IF EXISTS public.business_actor_role(uuid,text);
COMMIT;
