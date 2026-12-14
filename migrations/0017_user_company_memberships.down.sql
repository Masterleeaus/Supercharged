-- ============================================================
-- DOWN for migrations/0017_user_company_memberships.sql (issue #251).
-- Matches the ROLLBACK note in 0017. Removes memberships only; users.company_id is untouched.
-- DATA LOSS: removes every membership row. Disposable database or verified backup only.
-- ============================================================
-- Runs as one transaction (issue #700): if any statement fails, nothing is changed.
BEGIN;

DROP TABLE IF EXISTS user_company_memberships;

COMMIT;
