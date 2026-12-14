-- Reverses 0053. Refuses while any booking names a service, because dropping the columns would lose which
-- service and version priced it (the quote handoff in #668 relies on them).
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.chatbot_appointments') IS NOT NULL
    AND EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'chatbot_appointments' AND column_name = 'service_id') THEN
  IF EXISTS (SELECT 1 FROM public.chatbot_appointments WHERE service_id IS NOT NULL) THEN
   RAISE EXCEPTION 'bookings still name a catalogue service; keep 0053' USING ERRCODE = '55000';
  END IF;
 END IF;
END $guard$;
DROP TRIGGER IF EXISTS chatbot_appointments_service_snapshot ON public.chatbot_appointments;
DROP FUNCTION IF EXISTS public.chatbot_appointments_service_snapshot_guard();
DROP INDEX IF EXISTS public.chatbot_appointments_service_idx;
ALTER TABLE IF EXISTS public.chatbot_appointments
 DROP CONSTRAINT IF EXISTS chatbot_appointments_service_fk,
 DROP CONSTRAINT IF EXISTS chatbot_appointments_service_price_chk,
 DROP CONSTRAINT IF EXISTS chatbot_appointments_service_version_chk,
 DROP CONSTRAINT IF EXISTS chatbot_appointments_service_pair_chk,
 DROP COLUMN IF EXISTS service_version,
 DROP COLUMN IF EXISTS service_id;
COMMIT;
