BEGIN;
DROP FUNCTION IF EXISTS public.set_team_owner_approval_limit(uuid,text,bigint,integer);
DROP FUNCTION IF EXISTS public.team_approval_authority(uuid,text,bigint);
DROP TABLE IF EXISTS public.company_team_approval_limits;
COMMIT;
