-- ============================================================
-- Migration 0030: Titan Zero Front Desk (WordPress plugin) site connections.
--
-- One row per WordPress site connected to a Supercharged company. The plugin pairs with a
-- single-use code (contract central-pairing/1), then signs every hosted AI request with the
-- per-site secret (contract tzfd-ai/1). See docs/CENTRAL_LOGIN_AND_FRONT_DESK.md.
--
-- The secret is stored only as AES-256-GCM ciphertext (CREDENTIAL_ENCRYPTION_KEY, see
-- server/utils/credential-crypto.ts). The pairing code is stored only as a SHA-256 hash.
--
-- Product-global tables, like central_link_issued_nonces (0025): the pairing and AI endpoints find
-- the row by site id before the company is known, so there is no row-level security here. Every
-- admin query filters by company_id in code. No foreign key: there is no companies table on every deploy.
--
-- Idempotent (IF NOT EXISTS). Reversal: 0030_tzfd_site_connections.down.sql.
-- ============================================================
BEGIN;

CREATE TABLE IF NOT EXISTS tzfd_site_connections (
  id                 uuid         PRIMARY KEY,
  company_id         uuid         NOT NULL,
  label              varchar(120) NOT NULL DEFAULT '',
  site_id            varchar(64)  CHECK (site_id IS NULL OR site_id ~ '^[A-Za-z0-9_.-]{1,64}$'),
  secret_ciphertext  text         NOT NULL,
  status             varchar(16)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'revoked')),
  pairing_code_hash  char(64)     CHECK (pairing_code_hash IS NULL OR pairing_code_hash ~ '^[0-9a-f]{64}$'),
  pairing_expires_at timestamptz,
  created_by         varchar(255),
  created_at         timestamptz  NOT NULL DEFAULT now(),
  paired_at          timestamptz,
  revoked_at         timestamptz,
  last_used_at       timestamptz
);

CREATE INDEX IF NOT EXISTS tzfd_site_connections_company_idx ON tzfd_site_connections (company_id, status);
-- One active connection per site, and each pending code once.
CREATE UNIQUE INDEX IF NOT EXISTS tzfd_site_connections_active_site_idx
  ON tzfd_site_connections (site_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS tzfd_site_connections_code_idx
  ON tzfd_site_connections (pairing_code_hash) WHERE pairing_code_hash IS NOT NULL;

-- Single-use request nonces per site, kept until the signature window has passed.
CREATE TABLE IF NOT EXISTS tzfd_request_nonces (
  site_id    varchar(64) NOT NULL,
  nonce      char(32)    NOT NULL CHECK (nonce ~ '^[0-9a-f]{32}$'),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (site_id, nonce)
);
CREATE INDEX IF NOT EXISTS tzfd_request_nonces_expiry_idx ON tzfd_request_nonces (expires_at);

REVOKE ALL ON tzfd_site_connections FROM PUBLIC;
REVOKE ALL ON tzfd_request_nonces FROM PUBLIC;

COMMIT;
