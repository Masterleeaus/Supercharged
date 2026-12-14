-- Issue #630 (with #629 and PR #668): each booking keeps the catalogue service and the service version that
-- priced it. The quote handoff reads these instead of matching on price, so a booking and its quote name the
-- same service. Runs after 0052 (booking tables). PR #668 also used 0052 and needs the next free number.
-- Needs 0052 (chatbot_appointments) and 0046 (business_services).
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.chatbot_appointments') IS NULL OR to_regclass('public.business_services') IS NULL THEN
  RAISE EXCEPTION '0053 needs chatbot_appointments (0052) and business_services (0046)';
 END IF;
END $guard$;

ALTER TABLE public.chatbot_appointments
 ADD COLUMN IF NOT EXISTS service_id uuid,
 ADD COLUMN IF NOT EXISTS service_version integer;

ALTER TABLE public.chatbot_appointments DROP CONSTRAINT IF EXISTS chatbot_appointments_service_pair_chk;
ALTER TABLE public.chatbot_appointments ADD CONSTRAINT chatbot_appointments_service_pair_chk
 CHECK ((service_id IS NULL) = (service_version IS NULL));
ALTER TABLE public.chatbot_appointments DROP CONSTRAINT IF EXISTS chatbot_appointments_service_version_chk;
ALTER TABLE public.chatbot_appointments ADD CONSTRAINT chatbot_appointments_service_version_chk
 CHECK (service_version IS NULL OR service_version > 0);
-- A booking for a catalogue service always carries the price the server worked out.
ALTER TABLE public.chatbot_appointments DROP CONSTRAINT IF EXISTS chatbot_appointments_service_price_chk;
ALTER TABLE public.chatbot_appointments ADD CONSTRAINT chatbot_appointments_service_price_chk
 CHECK (service_id IS NULL OR price_cents IS NOT NULL);
-- Composite key: a booking can only name a service of its own company. Referential checks ignore RLS, so the
-- company_id in the key is what keeps companies apart here.
ALTER TABLE public.chatbot_appointments DROP CONSTRAINT IF EXISTS chatbot_appointments_service_fk;
ALTER TABLE public.chatbot_appointments ADD CONSTRAINT chatbot_appointments_service_fk
 FOREIGN KEY (company_id, service_id) REFERENCES public.business_services(company_id, id);
CREATE INDEX IF NOT EXISTS chatbot_appointments_service_idx
 ON public.chatbot_appointments(company_id, service_id) WHERE service_id IS NOT NULL;

-- The service, its version and the price are a snapshot taken when the booking is made. Once set they do not
-- change; a different service or price is a new booking.
CREATE OR REPLACE FUNCTION public.chatbot_appointments_service_snapshot_guard() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
 IF OLD.service_id IS NOT NULL AND (
   NEW.service_id IS DISTINCT FROM OLD.service_id
   OR NEW.service_version IS DISTINCT FROM OLD.service_version
   OR NEW.price_cents IS DISTINCT FROM OLD.price_cents
   OR NEW.currency IS DISTINCT FROM OLD.currency) THEN
  RAISE EXCEPTION 'booking service and price are fixed once set' USING ERRCODE = '23514';
 END IF;
 IF OLD.service_id IS NULL AND NEW.service_id IS NOT NULL THEN
  RAISE EXCEPTION 'a service can only be set when the booking is made' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS chatbot_appointments_service_snapshot ON public.chatbot_appointments;
CREATE TRIGGER chatbot_appointments_service_snapshot
 BEFORE UPDATE OF service_id, service_version, price_cents, currency ON public.chatbot_appointments
 FOR EACH ROW EXECUTE FUNCTION public.chatbot_appointments_service_snapshot_guard();
REVOKE ALL ON FUNCTION public.chatbot_appointments_service_snapshot_guard() FROM PUBLIC;
COMMIT;
