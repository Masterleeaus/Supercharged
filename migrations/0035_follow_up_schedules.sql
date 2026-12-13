-- ============================================================
-- Migration 0035: per-company follow-up schedules (issue #361).
--
-- Each company can change when quote, invoice and lead follow-ups go out, and when a person takes over.
-- One row per company and kind holds the edited schedule; a company with no row uses the built-in default.
-- The app validates every schedule before saving it (server/modules/marketing/workflows/follow-up-schedule.ts)
-- and validates it again when reading it back, so a bad row falls back to the default rather than sending.
--
-- Tenant key is company_id. Row-level security is enabled and forced, and the tenant policy applies to
-- desk_app, which withTenant() switches into. If desk_app does not exist, the policy is not created and the
-- table stays closed to the application (fail closed).
--
-- ROLLBACK (run by hand only if this migration must be undone): see 0035_follow_up_schedules.down.sql.
-- ============================================================
BEGIN;

CREATE TABLE IF NOT EXISTS follow_up_schedule_overrides (
  company_id  uuid         NOT NULL,
  kind        varchar(16)  NOT NULL CHECK (kind IN ('quote', 'invoice', 'lead')),
  schedule    jsonb        NOT NULL CHECK (jsonb_typeof(schedule) = 'object'),
  updated_by  varchar(64)  NULL,
  updated_at  timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, kind)
);

ALTER TABLE follow_up_schedule_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE follow_up_schedule_overrides FORCE ROW LEVEL SECURITY;

REVOKE ALL ON follow_up_schedule_overrides FROM PUBLIC;

DO $tenant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app') THEN
    DROP POLICY IF EXISTS follow_up_schedule_overrides_tenant_boundary ON follow_up_schedule_overrides;
    CREATE POLICY follow_up_schedule_overrides_tenant_boundary ON follow_up_schedule_overrides FOR ALL TO desk_app
      USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid)
      WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);
    GRANT SELECT, INSERT, UPDATE, DELETE ON follow_up_schedule_overrides TO desk_app;
  ELSE
    RAISE NOTICE 'desk_app role not found: follow-up schedule tenant policy not created; the table stays closed to the application until it exists';
  END IF;
END $tenant$;

COMMIT;
