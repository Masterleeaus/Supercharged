-- ============================================================
-- Migration 0040: copy users.company_id into user_company_memberships (issue #471 phase 2).
--
-- From phase 2 the active company at sign-in comes from user_company_memberships.
-- Migration 0017 copied users.company_id once; users given a company after that may
-- have no membership row. This copies any such user again so nobody loses their company.
--
-- Additive only: inserts rows, never updates or deletes. Idempotent (ON CONFLICT DO NOTHING).
-- Rollback: see 0040_backfill_user_company_memberships.down.sql (no-op by design).
-- ============================================================

DO $backfill$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'users'
      AND column_name = 'company_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = current_schema()
      AND table_name = 'user_company_memberships'
  ) THEN
    INSERT INTO user_company_memberships (user_id, company_id)
    SELECT u.id, u.company_id
    FROM users u
    WHERE u.company_id IS NOT NULL
    ON CONFLICT (user_id, company_id) DO NOTHING;
  END IF;
END $backfill$;
