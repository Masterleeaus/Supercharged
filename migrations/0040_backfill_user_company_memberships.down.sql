-- ============================================================
-- Rollback for 0040_backfill_user_company_memberships.sql (issue #471 phase 2).
--
-- Intentionally a no-op. 0040 only added membership rows that match each user's own
-- users.company_id, and those rows cannot be told apart from rows made by 0017 or by the app.
-- Deleting them could remove real memberships. Leaving them is safe: each one only lets a user
-- act for the company users.company_id already gave them.
-- ============================================================
-- Runs as one transaction (issue #700): if any statement fails, nothing is changed.
BEGIN;

SELECT 1;

COMMIT;
