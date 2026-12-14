-- Rollback for 0041_company_invitations.sql (issue #471 phase 3).
-- Drops the invitations and the membership role. Memberships themselves stay.
BEGIN;
DROP TABLE IF EXISTS company_invitations;
ALTER TABLE user_company_memberships DROP CONSTRAINT IF EXISTS user_company_memberships_role_check;
ALTER TABLE user_company_memberships DROP COLUMN IF EXISTS role;
COMMIT;
