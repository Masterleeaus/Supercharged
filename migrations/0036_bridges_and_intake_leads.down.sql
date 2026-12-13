-- Rollback for 0036_bridges_and_intake_leads.sql. Removes every bridge (their secrets go with them) and the lead inbox.
BEGIN;
DROP TABLE IF EXISTS intake_leads;
DROP TABLE IF EXISTS connector_bridges;
COMMIT;
