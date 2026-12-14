-- ============================================================
-- Migration 0038: Front Desk hosted plan level per company (contract tzfd-entitlements/1).
--
-- A connected Front Desk site asks GET /api/tzfd/entitlements which hosted plan its company has:
-- free, assistant or agent_team. Supercharged answers from this table (issue #471: Supercharged owns
-- entitlements now that Central is retired). No row means free.
--
-- Only a platform admin sets the level (billing.plans permission), so a company cannot raise its own.
-- The table is owner-only: the plan check and the platform admin routes both run on the owner pool,
-- and desk_app gets no grant. RLS is enabled with no policy for that reason.
-- No foreign key: there is no companies table on every deploy (same as 0030).
--
-- Idempotent. Reversal: 0038_tzfd_company_plans.down.sql.
-- ============================================================
BEGIN;

CREATE TABLE IF NOT EXISTS tzfd_company_plans (
  company_id  uuid         PRIMARY KEY,
  plan_level  varchar(16)  NOT NULL DEFAULT 'free' CHECK (plan_level IN ('free', 'assistant', 'agent_team')),
  updated_by  varchar(255),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);

REVOKE ALL ON tzfd_company_plans FROM PUBLIC;
ALTER TABLE tzfd_company_plans ENABLE ROW LEVEL SECURITY;

COMMIT;
