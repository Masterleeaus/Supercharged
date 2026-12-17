-- #1014: paid AI grants default deny, and are valid only for the current pairing.
-- Existing connection RLS and native admin checks remain the authority.
BEGIN;
ALTER TABLE public.tzfd_site_connections
 ADD COLUMN IF NOT EXISTS paid_assistant_allowed boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS paid_team_allowed boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS paid_grant_paired_at timestamptz,
 ADD COLUMN IF NOT EXISTS paid_grant_updated_at timestamptz,
 ADD COLUMN IF NOT EXISTS paid_grant_updated_by varchar(255);
COMMIT;
