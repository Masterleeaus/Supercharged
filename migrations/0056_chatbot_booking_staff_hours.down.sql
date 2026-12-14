-- Reverses 0056. Refuses while any staff hours or time off are stored, because dropping the tables would quietly
-- reopen times a staff member has blocked.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.chatbot_booking_staff_hours') IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.chatbot_booking_staff_hours) THEN
  RAISE EXCEPTION 'staff hours are stored; keep 0056' USING ERRCODE = '55000';
 END IF;
 IF to_regclass('public.chatbot_booking_staff_time_off') IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.chatbot_booking_staff_time_off) THEN
  RAISE EXCEPTION 'staff time off is stored; keep 0056' USING ERRCODE = '55000';
 END IF;
END $guard$;
DROP TABLE IF EXISTS public.chatbot_booking_staff_time_off;
DROP TABLE IF EXISTS public.chatbot_booking_staff_hours;
DROP FUNCTION IF EXISTS public.chatbot_booking_staff_time_off_guard();
DROP FUNCTION IF EXISTS public.chatbot_booking_staff_hours_guard();
COMMIT;
