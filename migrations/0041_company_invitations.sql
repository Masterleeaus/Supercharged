-- ============================================================
-- Migration 0041: company roles and email invitations (issue #471 phase 3).
--
-- 1. user_company_memberships gets a role: owner, admin or member.
--    Every existing row becomes member. A membership row does not prove who owns a company (a user can
--    belong to several), and nothing else in the schema records ownership, so no owner is inferred here.
--    Owners are set afterwards by a platform admin with
--    PUT /api/admin/companies/:companyId/members/:userId/role, which only changes an existing membership.
--    New rows default to member.
-- 2. company_invitations: one row per invite. Only the SHA-256 hash of the link's token is stored.
--    Single use (accepted_at), can be cancelled (revoked_at), expires (expires_at, 7 days by default).
--    At most one open invite per company and email.
--
-- Additive except for filling the new role column. Idempotent: safe to re-run.
-- Rollback: 0041_company_invitations.down.sql.
-- ============================================================

ALTER TABLE user_company_memberships ADD COLUMN IF NOT EXISTS role varchar(16);
UPDATE user_company_memberships SET role = 'member' WHERE role IS NULL;
ALTER TABLE user_company_memberships ALTER COLUMN role SET DEFAULT 'member';
ALTER TABLE user_company_memberships ALTER COLUMN role SET NOT NULL;

DO $role_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_company_memberships_role_check'
  ) THEN
    ALTER TABLE user_company_memberships
      ADD CONSTRAINT user_company_memberships_role_check CHECK (role IN ('owner', 'admin', 'member'));
  END IF;
END $role_check$;

CREATE TABLE IF NOT EXISTS company_invitations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL,
  email        text NOT NULL,
  role         varchar(16) NOT NULL CHECK (role IN ('admin', 'member')),
  token_hash   text NOT NULL UNIQUE,
  invited_by   varchar REFERENCES users(id) ON DELETE SET NULL,
  expires_at   timestamptz NOT NULL,
  accepted_at  timestamptz,
  accepted_by  varchar REFERENCES users(id) ON DELETE SET NULL,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (email = lower(email))
);

CREATE INDEX IF NOT EXISTS company_invitations_company_id_idx ON company_invitations (company_id);
CREATE UNIQUE INDEX IF NOT EXISTS company_invitations_one_open_per_email
  ON company_invitations (company_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
