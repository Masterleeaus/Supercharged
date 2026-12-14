-- ============================================================
-- DOWN for migrations/0052_chatbot_booking_tables.sql (issue #630).
-- Refuses to run while any booking table holds rows, so a rollback never deletes bookings, calendars, reminders,
-- holds or booking requests. Export and clear that data first, on purpose, if a rollback is really wanted.
-- On empty tables it drops the two new tables, then the booking tables promoted from the drafts, children first,
-- and the guard functions. chatbot_booking_reminder_sends (0016) has no foreign key to these tables, so it stays.
-- The btree_gist extension stays: other objects may use it.
-- ============================================================
BEGIN;
DO $keep$
DECLARE
 t text;
 found_row boolean;
BEGIN
 FOREACH t IN ARRAY ARRAY[
  'chatbot_booking_holds', 'chatbot_booking_requests', 'chatbot_booking_reminders',
  'chatbot_appointments', 'chatbot_booking_settings', 'chatbot_booking_calendars'
 ] LOOP
  IF to_regclass('public.' || t) IS NOT NULL THEN
   EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I)', t) INTO found_row;
   IF found_row THEN
    RAISE EXCEPTION 'Rollback refused: % still holds booking data', t USING ERRCODE = '55000';
   END IF;
  END IF;
 END LOOP;
END $keep$;
DROP TABLE IF EXISTS chatbot_booking_holds;
DROP TABLE IF EXISTS chatbot_booking_requests;
DROP TABLE IF EXISTS chatbot_booking_reminders;
DROP TABLE IF EXISTS chatbot_appointments;
DROP TABLE IF EXISTS chatbot_booking_settings;
DROP TABLE IF EXISTS chatbot_booking_calendars;
DROP FUNCTION IF EXISTS public.chatbot_appointment_guard();
DROP FUNCTION IF EXISTS public.chatbot_booking_hold_guard();
DROP FUNCTION IF EXISTS public.chatbot_booking_staff_is_active(uuid, text);
COMMIT;
