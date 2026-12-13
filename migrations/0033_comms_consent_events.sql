-- ============================================================
-- Migration 0033: durable, company-scoped contact consent records (issue #553).
--
-- Before this, the production pre-send gate had no consent store, so its loadContact returned null
-- and every gated send was refused as no_consent. This table holds each opt-in and opt-out per
-- company, channel and address. server/modules/comms/consent-store-postgres.ts reads and writes it.
--
-- Rows are append-only events. The pre-send gate reads every event for the address and applies
-- checkConsent (server/modules/comms/consent.ts): an opt-out is permanent and no later opt-in
-- reinstates it; an opt-in covers only the channel it names. channel 'all' is allowed for opt_out only.
--
-- Tenant key is company_id. Row-level security is enabled and forced. The tenant policy applies to the
-- restricted role desk_app, which withTenant() switches into for each query. If desk_app does not
-- exist, the policy is not created and the table stays closed to the application (fail closed).
--
-- Numbered 0033: candidates/0032_legacy_company_id_not_null.sql holds 0032.
--
-- ROLLBACK (run by hand only if this migration must be undone):
--   DROP TABLE IF EXISTS comms_consent_events;
--
-- Idempotent (IF NOT EXISTS / DROP POLICY IF EXISTS) so a later re-run is safe.
-- ============================================================

CREATE TABLE IF NOT EXISTS comms_consent_events (
  id           bigserial    PRIMARY KEY,
  company_id   uuid         NOT NULL,
  channel      varchar(16)  NOT NULL CHECK (channel IN ('email', 'sms', 'whatsapp', 'telegram', 'messenger', 'instagram', 'phone', 'all')),
  address      varchar(320) NOT NULL,
  action       varchar(8)   NOT NULL CHECK (action IN ('opt_in', 'opt_out')),
  source       varchar(8)   NOT NULL CHECK (source IN ('contact', 'staff', 'import', 'system')),
  timezone     varchar(64),
  occurred_at  timestamptz  NOT NULL,
  created_at   timestamptz  NOT NULL DEFAULT now(),
  CHECK (channel <> 'all' OR action = 'opt_out')
);

CREATE INDEX IF NOT EXISTS comms_consent_events_lookup
  ON comms_consent_events (company_id, address, channel);

ALTER TABLE comms_consent_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE comms_consent_events FORCE ROW LEVEL SECURITY;

DO $tenant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app') THEN
    DROP POLICY IF EXISTS comms_consent_events_tenant_boundary ON comms_consent_events;
    CREATE POLICY comms_consent_events_tenant_boundary ON comms_consent_events
      FOR ALL TO desk_app
      USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid)
      WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);
    -- Append-only for the application: no UPDATE or DELETE grant.
    GRANT SELECT, INSERT ON comms_consent_events TO desk_app;
    GRANT USAGE, SELECT ON SEQUENCE comms_consent_events_id_seq TO desk_app;
  ELSE
    RAISE NOTICE 'desk_app role not found: comms consent tenant policy not created; the table stays closed to the application until it exists';
  END IF;
END $tenant$;
