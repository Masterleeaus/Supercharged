-- #630: opaque lifetime identity for owner staff-hours compare-and-set.
-- Existing booking reads and hours records remain unchanged; only native
-- settings expose this SQL-owned generation. Reapply preserves all identities.
BEGIN;
ALTER TABLE public.chatbot_booking_staff_hours
 ADD COLUMN IF NOT EXISTS generation uuid NOT NULL DEFAULT gen_random_uuid();
CREATE OR REPLACE FUNCTION public.guard_staff_hours_generation() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='INSERT' THEN
  NEW.generation:=gen_random_uuid();
 ELSIF NEW.generation IS DISTINCT FROM OLD.generation THEN
  RAISE EXCEPTION 'Staff hours generation is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS staff_hours_generation_guard ON public.chatbot_booking_staff_hours;
CREATE TRIGGER staff_hours_generation_guard BEFORE INSERT OR UPDATE ON public.chatbot_booking_staff_hours
 FOR EACH ROW EXECUTE FUNCTION public.guard_staff_hours_generation();
COMMIT;
