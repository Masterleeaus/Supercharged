-- Rolling back revokes all paid grants; the signed service fails closed.
BEGIN;
ALTER TABLE public.tzfd_site_connections
 DROP COLUMN IF EXISTS paid_grant_updated_by,
 DROP COLUMN IF EXISTS paid_grant_updated_at,
 DROP COLUMN IF EXISTS paid_grant_paired_at,
 DROP COLUMN IF EXISTS paid_team_allowed,
 DROP COLUMN IF EXISTS paid_assistant_allowed;
COMMIT;
