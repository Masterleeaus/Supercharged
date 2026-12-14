-- ============================================================
-- DOWN for migrations/0044_chatbot_booking_tables.sql (issue #630).
-- Drops the two new tables, then the booking tables 0044 promoted from the drafts, children first.
-- DATA LOSS: removes every booking, calendar, reminder, hold and booking request. Disposable database or
-- verified backup only. chatbot_booking_reminder_sends (0016) has no foreign key to these tables, so it stays.
-- The btree_gist extension stays: other objects may use it.
-- ============================================================
BEGIN;
DROP TABLE IF EXISTS chatbot_booking_holds;
DROP TABLE IF EXISTS chatbot_booking_requests;
DROP TABLE IF EXISTS chatbot_booking_reminders;
DROP TABLE IF EXISTS chatbot_appointments;
DROP TABLE IF EXISTS chatbot_booking_settings;
DROP TABLE IF EXISTS chatbot_booking_calendars;
COMMIT;
