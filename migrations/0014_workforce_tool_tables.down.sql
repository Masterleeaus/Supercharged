-- ============================================================
-- DOWN for migrations/0014_workforce_tool_tables.sql (issue #251).
--
-- Drops the 39 workforce tool tables that 0014 creates, children before parents.
-- Indexes, composite foreign keys and policies on these tables go with them.
--
-- NOT dropped here: companies. 0014 declares it with CREATE TABLE IF NOT EXISTS, so it may
-- predate this migration (DRAFT_companies_foundation.sql). Dropping it is a separate, explicit
-- decision. Run it by hand only if this database never had companies before 0014.
--
-- ROLLBACK FLOOR (issue #700): this down refuses, before dropping anything, while a table it does
-- not own still has a foreign key or a view on one of these tables. On any database that has run
-- 0046 to 0048, the retained service_invoices table points at clients, work_orders and estimates
-- (0048's down keeps invoices on purpose, to protect financial history). There the lowest supported
-- rollback point is 0015: roll back down to and including 0015's down file, and 0014 stays.
-- See docs/MIGRATION_ROLLBACK.md.
--
-- DATA LOSS: this removes every row in these tables. Run only on a disposable database or after a
-- verified backup. Not run by scripts/run-safe-migration.mjs.
-- ============================================================
-- Runs as one transaction (issue #700): if any statement fails, nothing is changed.
BEGIN;

DO $floor$
DECLARE
  owned text[] := ARRAY[
    'water_test_results', 'water_tests', 'pool_equipment_faults', 'pool_equipment', 'pool_profiles', 'compliance_documents',
    'compliance_certificates', 'complaints', 'feedback_responses', 'review_alerts', 'reviews', 'collection_notes',
    'disputes', 'opportunities', 'quote_requests', 'estimates', 'maintenance_plans', 'service_agreements',
    'business_hours', 'staff_tasks', 'timesheet_flags', 'timesheets', 'crew_rosters', 'end_of_lease_checklists',
    'supplier_bills', 'purchase_orders', 'inventory_items', 'job_material_lines', 'job_signoffs', 'job_notes',
    'visit_media', 'visit_checklist_items', 'visits', 'work_orders', 'property_issues', 'property_contacts',
    'properties', 'client_merge_suggestions', 'clients'
  ];
  blockers text;
BEGIN
  SELECT string_agg(item, ', ' ORDER BY item) INTO blockers FROM (
    SELECT format('%s (foreign key %s on %s)', ref.relname, c.conname, src.relname) AS item
    FROM pg_constraint c
    JOIN pg_class ref ON ref.oid = c.confrelid
    JOIN pg_namespace rn ON rn.oid = ref.relnamespace AND rn.nspname = 'public'
    JOIN pg_class src ON src.oid = c.conrelid
    WHERE c.contype = 'f' AND ref.relname = ANY(owned) AND NOT (src.relname = ANY(owned))
    UNION
    SELECT DISTINCT format('%s (view %s)', ref.relname, v.relname)
    FROM pg_depend d
    JOIN pg_rewrite rw ON rw.oid = d.objid
    JOIN pg_class v ON v.oid = rw.ev_class
    JOIN pg_class ref ON ref.oid = d.refobjid
    JOIN pg_namespace rn ON rn.oid = ref.relnamespace AND rn.nspname = 'public'
    WHERE d.classid = 'pg_rewrite'::regclass AND ref.relname = ANY(owned) AND v.oid <> ref.oid
      AND NOT (v.relname = ANY(owned))
  ) found;
  IF blockers IS NOT NULL THEN
    RAISE EXCEPTION '0014 down refused, nothing was dropped: other tables still depend on: %', blockers
      USING HINT = 'This is below the supported rollback floor. Stop after the 0015 down file and keep 0014. See docs/MIGRATION_ROLLBACK.md.';
  END IF;
END $floor$;

DROP TABLE IF EXISTS water_test_results;
DROP TABLE IF EXISTS water_tests;
DROP TABLE IF EXISTS pool_equipment_faults;
DROP TABLE IF EXISTS pool_equipment;
DROP TABLE IF EXISTS pool_profiles;
DROP TABLE IF EXISTS compliance_documents;
DROP TABLE IF EXISTS compliance_certificates;
DROP TABLE IF EXISTS complaints;
DROP TABLE IF EXISTS feedback_responses;
DROP TABLE IF EXISTS review_alerts;
DROP TABLE IF EXISTS reviews;
DROP TABLE IF EXISTS collection_notes;
DROP TABLE IF EXISTS disputes;
DROP TABLE IF EXISTS opportunities;
DROP TABLE IF EXISTS quote_requests;
DROP TABLE IF EXISTS estimates;
DROP TABLE IF EXISTS maintenance_plans;
DROP TABLE IF EXISTS service_agreements;
DROP TABLE IF EXISTS business_hours;
DROP TABLE IF EXISTS staff_tasks;
DROP TABLE IF EXISTS timesheet_flags;
DROP TABLE IF EXISTS timesheets;
DROP TABLE IF EXISTS crew_rosters;
DROP TABLE IF EXISTS end_of_lease_checklists;
DROP TABLE IF EXISTS supplier_bills;
DROP TABLE IF EXISTS purchase_orders;
DROP TABLE IF EXISTS inventory_items;
DROP TABLE IF EXISTS job_material_lines;
DROP TABLE IF EXISTS job_signoffs;
DROP TABLE IF EXISTS job_notes;
DROP TABLE IF EXISTS visit_media;
DROP TABLE IF EXISTS visit_checklist_items;
DROP TABLE IF EXISTS visits;
DROP TABLE IF EXISTS work_orders;
DROP TABLE IF EXISTS property_issues;
DROP TABLE IF EXISTS property_contacts;
DROP TABLE IF EXISTS properties;
DROP TABLE IF EXISTS client_merge_suggestions;
DROP TABLE IF EXISTS clients;

COMMIT;
