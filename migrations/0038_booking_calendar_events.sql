-- ============================================================
-- Migration 0038: booking calendar events (issue #354).
--
-- One row per booking per connected work calendar (Google Calendar, Outlook). Holds the event id the calendar
-- returned, so a later cancel or move acts on the same event, and the sync status. No customer details and no
-- credentials are stored here.
--
-- Tenant key is company_id. Row-level security is enabled and forced, and the tenant policy applies to desk_app,
-- which withTenant() switches into. If desk_app does not exist, the policy is not created and the table stays
-- closed to the application (fail closed).
-- ROLLBACK (run by hand only if this migration must be undone): see 0038_booking_calendar_events.down.sql.
-- ============================================================
BEGIN;

CREATE TABLE IF NOT EXISTS booking_calendar_events (
  company_id      uuid          NOT NULL,
  appointment_id  varchar(64)   NOT NULL,
  connector_id    varchar(64)   NOT NULL CHECK (connector_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  event_id        varchar(1024) NOT NULL,
  status          varchar(16)   NOT NULL CHECK (status IN ('held', 'confirmed', 'cancelled')),
  starts_at       timestamptz   NOT NULL,
  ends_at         timestamptz   NOT NULL,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  updated_at      timestamptz   NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, appointment_id, connector_id)
);

ALTER TABLE booking_calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_calendar_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON booking_calendar_events FROM PUBLIC;

DO $tenant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app') THEN
    DROP POLICY IF EXISTS booking_calendar_events_tenant_boundary ON booking_calendar_events;
    CREATE POLICY booking_calendar_events_tenant_boundary ON booking_calendar_events FOR ALL TO desk_app
      USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid)
      WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);
    GRANT SELECT, INSERT, UPDATE, DELETE ON booking_calendar_events TO desk_app;
  ELSE
    RAISE NOTICE 'desk_app role not found: booking_calendar_events tenant policy not created; the table stays closed to the application until it exists';
  END IF;
END $tenant$;

COMMIT;
