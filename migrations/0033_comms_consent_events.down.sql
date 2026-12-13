-- ============================================================
-- DOWN for migrations/0033_comms_consent_events.sql (issue #553).
-- Reviewed reversal of the contact consent table. Run by hand only, on a disposable database or after
-- the code no longer reads or writes it. The runner never runs down files. Dropping the table loses every
-- recorded opt-in, so the pre-send gate then refuses those sends as no_consent until consent is recorded again.
-- ============================================================
BEGIN;
DROP TABLE IF EXISTS comms_consent_events;
COMMIT;
