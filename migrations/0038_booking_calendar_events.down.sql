-- Rollback for 0038_booking_calendar_events.sql. Forgets which calendar event belongs to which booking; the
-- events stay in the calendars.
BEGIN;
DROP TABLE IF EXISTS booking_calendar_events;
COMMIT;
