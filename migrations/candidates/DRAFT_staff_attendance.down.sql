-- Destructive rollback is for disposable test databases only.
BEGIN;
DROP TABLE IF EXISTS public.staff_attendance_events;
DROP TABLE IF EXISTS public.staff_attendance_sessions;
DROP FUNCTION IF EXISTS public.reject_attendance_event_mutation();
COMMIT;

