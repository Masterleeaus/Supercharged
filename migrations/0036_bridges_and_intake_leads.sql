-- ============================================================
-- Migration 0036: Zapier, Make and n8n bridges, and the company lead inbox (issue #359).
--
-- connector_bridges: one row per bridge a company admin creates. The shared signing secret is stored only
-- sealed by the app's SecretBox (never plain). Inbound requests must carry a valid signature and a fresh
-- timestamp; the optional outbound URL receives signed events such as booking.created.
-- intake_leads: leads that arrive from outside (a bridge today, the web form and widget later), one canonical
-- shape per lead. The same source reference cannot create two leads.
--
-- Tenant key is company_id on both tables. Row-level security is enabled and forced, and the tenant policy
-- applies to desk_app, which withTenant() switches into. If desk_app does not exist, the policies are not
-- created and the tables stay closed to the application (fail closed).
--
-- ROLLBACK (run by hand only if this migration must be undone): see 0036_bridges_and_intake_leads.down.sql.
-- ============================================================
BEGIN;

CREATE TABLE IF NOT EXISTS connector_bridges (
  company_id       uuid          NOT NULL,
  bridge_id        varchar(64)   NOT NULL CHECK (bridge_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  label            varchar(80)   NOT NULL,
  connector_id     varchar(64)   NOT NULL,
  allowed_actions  text[]        NOT NULL DEFAULT '{}',
  secret_sealed    text          NOT NULL,
  key_version      varchar(32)   NOT NULL,
  outbound_url     text          NULL CHECK (outbound_url IS NULL OR outbound_url LIKE 'https://%'),
  outbound_events  text[]        NOT NULL DEFAULT '{}',
  created_by       varchar(64)   NULL,
  created_at       timestamptz   NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, bridge_id)
);

CREATE TABLE IF NOT EXISTS intake_leads (
  company_id   uuid          NOT NULL,
  id           uuid          NOT NULL DEFAULT gen_random_uuid(),
  source       varchar(32)   NOT NULL,
  source_ref   varchar(160)  NULL,
  name         varchar(120)  NOT NULL,
  email        varchar(254)  NULL,
  phone        varchar(40)   NULL,
  message      text          NOT NULL,
  dedupe_key   varchar(260)  NULL,
  received_at  timestamptz   NOT NULL,
  created_at   timestamptz   NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS intake_leads_source_ref_unique ON intake_leads (company_id, source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS intake_leads_received_idx ON intake_leads (company_id, received_at DESC);

ALTER TABLE connector_bridges ENABLE ROW LEVEL SECURITY;
ALTER TABLE connector_bridges FORCE ROW LEVEL SECURITY;
REVOKE ALL ON connector_bridges FROM PUBLIC;

ALTER TABLE intake_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE intake_leads FORCE ROW LEVEL SECURITY;
REVOKE ALL ON intake_leads FROM PUBLIC;

DO $tenant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app') THEN
    DROP POLICY IF EXISTS connector_bridges_tenant_boundary ON connector_bridges;
    CREATE POLICY connector_bridges_tenant_boundary ON connector_bridges FOR ALL TO desk_app
      USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid)
      WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);
    GRANT SELECT, INSERT, UPDATE, DELETE ON connector_bridges TO desk_app;
    DROP POLICY IF EXISTS intake_leads_tenant_boundary ON intake_leads;
    CREATE POLICY intake_leads_tenant_boundary ON intake_leads FOR ALL TO desk_app
      USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid)
      WITH CHECK (company_id = nullif(current_setting('app.company_id', true), '')::uuid);
    GRANT SELECT, INSERT, UPDATE, DELETE ON intake_leads TO desk_app;
  ELSE
    RAISE NOTICE 'desk_app role not found: bridge and lead inbox tenant policies not created; the tables stay closed to the application until it exists';
  END IF;
END $tenant$;

COMMIT;
