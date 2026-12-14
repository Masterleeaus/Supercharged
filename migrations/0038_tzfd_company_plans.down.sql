-- Rollback for 0038_tzfd_company_plans.sql. Removes the Front Desk plan levels; sites then read as free.
BEGIN;
DROP TABLE IF EXISTS tzfd_company_plans;
COMMIT;
