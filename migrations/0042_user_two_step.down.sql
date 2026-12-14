-- Rollback for 0042_user_two_step.sql (issue #471 phase 4).
-- Removes two-step login. Every account goes back to password-only sign-in; saved authenticator secrets
-- and backup codes are deleted and cannot be restored.
BEGIN;
DROP TABLE IF EXISTS two_step_challenges;
DROP TABLE IF EXISTS user_two_step_backup_codes;
DROP TABLE IF EXISTS user_two_step;
COMMIT;
