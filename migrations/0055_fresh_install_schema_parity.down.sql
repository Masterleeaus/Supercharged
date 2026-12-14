-- ============================================================
-- Reverse of 0055_fresh_install_schema_parity.sql (issue #696).
--
-- What it removes: the five workforce runtime tables, but only while they hold no rows. If any of them
-- has rows the whole down stops with an error and changes nothing, so run history is never lost.
--
-- What it keeps, on purpose: the added columns, indexes, foreign keys, conversation checks and the
-- row-level security from step 5 (0031's down removes those policies, as it does on upgraded databases).
-- Databases that are older than this migration already had these columns from `drizzle-kit push`, and
-- there is no way to tell those apart from columns this migration added. Dropping them would delete
-- tenant keys (company_id) and call, booking and conversation data the app reads. Keeping them is
-- harmless for older code, which never reads a column it does not know.
-- Single transaction: a failure leaves the database as it was.
-- ============================================================
BEGIN;

DO $down$
DECLARE
 t text;
 has_rows boolean;
BEGIN
 FOREACH t IN ARRAY ARRAY['workforce_tool_calls','workforce_tasks','workforce_audit_events','workforce_agents','workforce_runs'] LOOP
  IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
   EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I)', t) INTO has_rows;
   IF has_rows THEN
    RAISE EXCEPTION '0055 down: % has rows; refusing to drop workforce history', t;
   END IF;
  END IF;
 END LOOP;
END $down$;

DROP TABLE IF EXISTS public.workforce_tool_calls;
DROP TABLE IF EXISTS public.workforce_tasks;
DROP TABLE IF EXISTS public.workforce_audit_events;
DROP TABLE IF EXISTS public.workforce_agents;
DROP TABLE IF EXISTS public.workforce_runs;

COMMIT;
