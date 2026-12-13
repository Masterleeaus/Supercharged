-- ============================================================
-- Migration 0037: lead origin and same-customer link for the lead inbox (issue #358).
--
-- origin: where the enquiry first came from when it arrived through a bridge or the website, for example
-- hipages or airtasker, so a lead keeps its source attribution. The app accepts only a fixed list of values.
-- customer_lead_id: the first lead in the company for the same customer (same email, or same phone when there is
-- no email). Null on that first lead. Lets the inbox show one customer across sources.
--
-- Adds columns only; the row-level security from 0036 still applies.
-- ROLLBACK (run by hand only if this migration must be undone): see 0037_intake_lead_origin.down.sql.
-- ============================================================
BEGIN;

ALTER TABLE intake_leads ADD COLUMN IF NOT EXISTS origin varchar(32) NULL;
ALTER TABLE intake_leads ADD COLUMN IF NOT EXISTS customer_lead_id uuid NULL;
CREATE INDEX IF NOT EXISTS intake_leads_dedupe_idx ON intake_leads (company_id, dedupe_key, received_at) WHERE dedupe_key IS NOT NULL;

COMMIT;
