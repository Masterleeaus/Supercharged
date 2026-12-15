-- Roll back the application first. This invalidates open editor tokens;
-- it does not delete working hours, leave, or bookings.
BEGIN;
DROP TRIGGER IF EXISTS staff_hours_generation_guard ON public.chatbot_booking_staff_hours;
DROP FUNCTION IF EXISTS public.guard_staff_hours_generation();
ALTER TABLE public.chatbot_booking_staff_hours DROP COLUMN IF EXISTS generation;
COMMIT;
