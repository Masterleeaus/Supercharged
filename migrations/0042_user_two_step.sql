-- ============================================================
-- Migration 0042: optional two-step login (issue #471 phase 4).
--
-- 1. user_two_step: one row per user who has started or finished setting up an authenticator app.
--    secret_encrypted holds the TOTP secret encrypted with CREDENTIAL_ENCRYPTION_KEY (AES-256-GCM,
--    server/utils/credential-crypto.ts). confirmed_at is NULL until the user proves the app works; only
--    then is two-step on. last_used_step blocks replaying a code.
-- 2. user_two_step_backup_codes: single-use backup codes. Only SHA-256 hashes are stored.
-- 3. two_step_challenges: the short-lived step between a correct password and a session. Only the hash of
--    the challenge token is stored. Single use, expires after 5 minutes, at most 5 tries.
--
-- Additive only: no existing row changes. Idempotent: safe to re-run.
-- Rollback: 0042_user_two_step.down.sql.
-- ============================================================

CREATE TABLE IF NOT EXISTS user_two_step (
  user_id           varchar PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_encrypted  text NOT NULL,
  confirmed_at      timestamptz,
  last_used_step    bigint,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_two_step_backup_codes (
  id          bigserial PRIMARY KEY,
  user_id     varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   text NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_hash)
);

CREATE TABLE IF NOT EXISTS two_step_challenges (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  purpose     varchar(8) NOT NULL CHECK (purpose IN ('verify', 'enrol')),
  attempts    integer NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS two_step_challenges_user_idx ON two_step_challenges (user_id);
CREATE INDEX IF NOT EXISTS two_step_challenges_expires_idx ON two_step_challenges (expires_at);

REVOKE ALL ON user_two_step FROM PUBLIC;
REVOKE ALL ON user_two_step_backup_codes FROM PUBLIC;
REVOKE ALL ON two_step_challenges FROM PUBLIC;
