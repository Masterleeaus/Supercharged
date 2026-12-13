-- ============================================================
-- Migration 0036: Free hosted AI spending cap for the Front Desk (Scheduling & Enquiries Manager) plugin.
-- Front Desk issue #542, Supercharged issues #477 and #474. Design: docs/FRONT_DESK_FREE_AI_BUDGET.md.
--
-- tzfd_ai_budget_ledger: one row per month (Australia/Melbourne), per scope: each site, each company and one
--   global row. reserved_micro holds money set aside for calls in flight, spent_micro what settled calls cost,
--   both in micro-AUD (1 AUD = 1,000,000). requests counts admitted calls (site rows).
-- tzfd_ai_usage_receipts: one durable receipt per model call attempt. idempotency_key (site:nonce:attempt) is
--   unique, so the same signed request can never be charged twice. Holds counts and money only: no question,
--   answer or other request content.
-- tzfd_ai_controls: the database kill switch (name 'free_ai', enabled false = paused), set by the operator
--   script scripts/tzfd-free-ai.mjs.
--
-- Access: the AI endpoint reserves and settles on the owner pool before any company session exists (as with
-- tzfd_site_connections in 0030). The company admin usage read runs in withTenant as desk_app: the policy lets
-- desk_app SELECT ledger rows of app.company_id only (the global row has no company and is never visible).
-- Receipts and controls are owner only.
--
-- Idempotent (IF NOT EXISTS / DROP POLICY IF EXISTS). Reversal: 0036_tzfd_free_ai_budget.down.sql.
-- ============================================================
BEGIN;

CREATE TABLE IF NOT EXISTS tzfd_ai_budget_ledger (
  period          char(7)      NOT NULL CHECK (period ~ '^[0-9]{4}-[0-9]{2}$'),
  scope           varchar(8)   NOT NULL CHECK (scope IN ('site', 'company', 'global')),
  scope_id        varchar(64)  NOT NULL,
  company_id      uuid,
  reserved_micro  bigint       NOT NULL DEFAULT 0 CHECK (reserved_micro >= 0),
  spent_micro     bigint       NOT NULL DEFAULT 0 CHECK (spent_micro >= 0),
  requests        integer      NOT NULL DEFAULT 0 CHECK (requests >= 0),
  updated_at      timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (period, scope, scope_id),
  CHECK ((scope = 'global') = (company_id IS NULL))
);
CREATE INDEX IF NOT EXISTS tzfd_ai_budget_ledger_company_idx ON tzfd_ai_budget_ledger (company_id, period);

CREATE TABLE IF NOT EXISTS tzfd_ai_usage_receipts (
  id                  uuid         PRIMARY KEY,
  idempotency_key     varchar(140) NOT NULL UNIQUE,
  period              char(7)      NOT NULL,
  site_id             varchar(64)  NOT NULL,
  company_id          uuid         NOT NULL,
  connection_id       uuid         NOT NULL,
  feature             varchar(40)  NOT NULL,
  purpose             varchar(12)  NOT NULL CHECK (purpose IN ('interactive', 'background')),
  provider            varchar(40)  NOT NULL,
  model               varchar(80)  NOT NULL,
  model_version       varchar(80),
  provider_request_id varchar(120),
  price_version       varchar(64)  NOT NULL,
  input_nano_usd      integer      NOT NULL CHECK (input_nano_usd >= 0),
  output_nano_usd     integer      NOT NULL CHECK (output_nano_usd >= 0),
  fx_ppm              integer      NOT NULL CHECK (fx_ppm > 0),
  attempt             smallint     NOT NULL CHECK (attempt BETWEEN 1 AND 5),
  estimate_in_tokens  integer      NOT NULL CHECK (estimate_in_tokens >= 0),
  estimate_out_tokens integer      NOT NULL CHECK (estimate_out_tokens >= 0),
  estimate_micro      bigint       NOT NULL CHECK (estimate_micro >= 0),
  actual_micro        bigint       CHECK (actual_micro IS NULL OR actual_micro >= 0),
  tokens_in           integer,
  tokens_out          integer,
  embedding_tokens    integer,
  usage_reported      boolean      NOT NULL DEFAULT false,
  status              varchar(20)  NOT NULL DEFAULT 'reserved'
                      CHECK (status IN ('reserved', 'settled', 'settled_uncertain', 'released')),
  outcome             varchar(40),
  created_at          timestamptz  NOT NULL DEFAULT now(),
  settled_at          timestamptz,
  CHECK ((status = 'reserved') = (settled_at IS NULL)),
  CHECK (status NOT IN ('settled', 'settled_uncertain') OR actual_micro IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS tzfd_ai_usage_receipts_open_idx ON tzfd_ai_usage_receipts (created_at) WHERE status = 'reserved';
CREATE INDEX IF NOT EXISTS tzfd_ai_usage_receipts_period_idx ON tzfd_ai_usage_receipts (period, company_id, site_id);

CREATE TABLE IF NOT EXISTS tzfd_ai_controls (
  name        varchar(32)  PRIMARY KEY,
  enabled     boolean      NOT NULL,
  updated_by  varchar(120) NOT NULL DEFAULT '',
  updated_at  timestamptz  NOT NULL DEFAULT now()
);

REVOKE ALL ON tzfd_ai_budget_ledger FROM PUBLIC;
REVOKE ALL ON tzfd_ai_usage_receipts FROM PUBLIC;
REVOKE ALL ON tzfd_ai_controls FROM PUBLIC;

ALTER TABLE tzfd_ai_budget_ledger ENABLE ROW LEVEL SECURITY;

DO $tenant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app') THEN
    DROP POLICY IF EXISTS tzfd_ai_budget_ledger_tenant_read ON tzfd_ai_budget_ledger;
    CREATE POLICY tzfd_ai_budget_ledger_tenant_read ON tzfd_ai_budget_ledger
      FOR SELECT TO desk_app
      USING (company_id = nullif(current_setting('app.company_id', true), '')::uuid);
    GRANT SELECT ON tzfd_ai_budget_ledger TO desk_app;
  ELSE
    RAISE NOTICE 'desk_app role not found: Free AI usage read policy not created; the admin usage route stays closed until it exists';
  END IF;
END $tenant$;

COMMIT;
