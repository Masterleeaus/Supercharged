-- ============================================================
-- Migration 0034: durable connector platform storage (issues #351, #353).
--
-- Before this, the connector registry settings, the credential vault and the admin state were held in
-- memory only, so nothing could be connected for a company. server/connectors/postgres-stores.ts reads
-- and writes these tables.
--
--   connector_company_settings  which connectors a company has enabled, and their non-secret config
--   connector_credentials       sealed credentials (AES-256-GCM via SecretBox, company and connector bound as
--                               associated data). Plaintext never reaches the database.
--   connector_state             paused flag, last success, last error code and error count for the admin view
--   connector_oauth_pending     one row per OAuth connect in progress, keyed by the SHA-256 of the state value.
--                               Single use, ten minutes. Holds no token.
--
-- Tenant key is company_id on the first three tables. Row-level security is enabled and forced, and the
-- tenant policy applies to desk_app, which withTenant() switches into. If desk_app does not exist, the
-- policies are not created and the tables stay closed to the application (fail closed).
-- connector_oauth_pending is read only inside withTenant too: the company is the signed-in user's,
-- and a row for another company is not visible.
--
-- ROLLBACK (run by hand only if this migration must be undone): see 0034_connectors.down.sql.
-- ============================================================
BEGIN;

CREATE TABLE IF NOT EXISTS connector_company_settings (
  company_id    uuid         NOT NULL,
  connector_id  varchar(64)  NOT NULL CHECK (connector_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  enabled       boolean      NOT NULL DEFAULT false,
  config        jsonb        NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config) = 'object'),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, connector_id)
);

CREATE TABLE IF NOT EXISTS connector_credentials (
  company_id    uuid         NOT NULL,
  connector_id  varchar(64)  NOT NULL CHECK (connector_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  sealed        text         NOT NULL CHECK (length(sealed) BETWEEN 1 AND 65536),
  key_version   varchar(32)  NOT NULL,
  saved_at      timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, connector_id)
);

CREATE TABLE IF NOT EXISTS connector_state (
  company_id       uuid         NOT NULL,
  connector_id     varchar(64)  NOT NULL CHECK (connector_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  paused           boolean      NOT NULL DEFAULT false,
  last_success_at  timestamptz  NULL,
  last_error_code  varchar(64)  NULL,
  error_count      integer      NOT NULL DEFAULT 0 CHECK (error_count >= 0),
  updated_at       timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, connector_id)
);

CREATE TABLE IF NOT EXISTS connector_oauth_pending (
  state_hash    char(64)     PRIMARY KEY CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  company_id    uuid         NOT NULL,
  connector_id  varchar(64)  NOT NULL CHECK (connector_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  verifier      text         NOT NULL CHECK (length(verifier) BETWEEN 43 AND 128),
  expires_at    timestamptz  NOT NULL
);
CREATE INDEX IF NOT EXISTS connector_oauth_pending_expiry_idx ON connector_oauth_pending (expires_at);

ALTER TABLE connector_company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE connector_company_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE connector_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE connector_credentials FORCE ROW LEVEL SECURITY;
ALTER TABLE connector_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE connector_state FORCE ROW LEVEL SECURITY;
ALTER TABLE connector_oauth_pending ENABLE ROW LEVEL SECURITY;
ALTER TABLE connector_oauth_pending FORCE ROW LEVEL SECURITY;

REVOKE ALL ON connector_company_settings, connector_credentials, connector_state, connector_oauth_pending FROM PUBLIC;

DO $tenant$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app') THEN
    FOREACH t IN ARRAY ARRAY['connector_company_settings', 'connector_credentials', 'connector_state', 'connector_oauth_pending'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant_boundary', t);
      EXECUTE format(
        'CREATE POLICY %I ON %I FOR ALL TO desk_app '
        'USING (company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid) '
        'WITH CHECK (company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid)',
        t || '_tenant_boundary', t);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO desk_app', t);
    END LOOP;
  ELSE
    RAISE NOTICE 'desk_app role not found: connector tenant policies not created; the tables stay closed to the application until it exists';
  END IF;
END $tenant$;

COMMIT;
