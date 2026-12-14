-- Rollback for 0041_company_invitations.sql (issue #471 phase 3).
--
-- Data-preserving: removes only the invitation feature. It keeps
--   - user_company_memberships.role and its CHECK, so owners and admins named by a platform admin are not lost;
--   - company_role_changes, the record of who changed which role and when.
-- Code from before 0041 never reads the role column, and new rows still default to member, so older code
-- runs unchanged with these left in place. Re-applying 0041 afterwards is safe: every step is IF NOT EXISTS.
--
-- What this loses: open, used and cancelled invitations. Invitation links stop working; people who already
-- joined keep their membership and role. To remove the role column or the record as well, do it by hand
-- after exporting them; that is deliberately not part of this rollback.
BEGIN;
DROP TABLE IF EXISTS company_invitations;
COMMIT;
