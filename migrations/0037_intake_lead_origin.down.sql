-- Rollback for 0037_intake_lead_origin.sql. Removes lead origin and the same-customer link; the leads stay.
BEGIN;
DROP INDEX IF EXISTS intake_leads_dedupe_idx;
ALTER TABLE intake_leads DROP COLUMN IF EXISTS customer_lead_id;
ALTER TABLE intake_leads DROP COLUMN IF EXISTS origin;
COMMIT;
