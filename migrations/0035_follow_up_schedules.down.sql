-- Rollback for 0035_follow_up_schedules.sql. Removes edited follow-up schedules; every company goes back to the defaults.
BEGIN;
DROP TABLE IF EXISTS follow_up_schedule_overrides;
COMMIT;
