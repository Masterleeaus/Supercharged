-- Never erase a booking/quote/visit relationship. An empty installation can
-- revert these columns; once links exist, retain the migration and roll forward.
BEGIN;
DO $guard$ BEGIN
 IF EXISTS (SELECT 1 FROM public.estimates WHERE booking_id IS NOT NULL)
 OR EXISTS (SELECT 1 FROM public.chatbot_booking_customer_links) THEN
  RAISE EXCEPTION 'Booking links exist: preserve business history and roll forward';
 END IF;
END $guard$;
DROP TRIGGER IF EXISTS chatbot_booking_sync_job_visit ON public.chatbot_appointments;
DROP FUNCTION IF EXISTS public.sync_booking_job_visit();
DROP TRIGGER IF EXISTS estimate_booking_job_visit_guard ON public.estimates;
DROP TRIGGER IF EXISTS estimate_booking_link_guard ON public.estimates;
DROP FUNCTION IF EXISTS public.require_booking_job_visit();
DROP FUNCTION IF EXISTS public.guard_estimate_booking_link();
ALTER TABLE public.estimates DROP CONSTRAINT IF EXISTS estimates_booking_snapshot_chk;
ALTER TABLE public.estimates DROP CONSTRAINT IF EXISTS estimates_booking_visit_fk;
ALTER TABLE public.estimates DROP CONSTRAINT IF EXISTS estimates_booking_fk;
DROP INDEX IF EXISTS public.estimates_company_booking_uidx;
DROP INDEX IF EXISTS public.estimates_company_booking_visit_uidx;
ALTER TABLE public.estimates DROP COLUMN IF EXISTS booking_visit_id, DROP COLUMN IF EXISTS booking_staff_user_id, DROP COLUMN IF EXISTS booking_ends_at, DROP COLUMN IF EXISTS booking_starts_at, DROP COLUMN IF EXISTS booking_version, DROP COLUMN IF EXISTS booking_id;
DROP TABLE IF EXISTS public.chatbot_booking_customer_links;
COMMIT;
