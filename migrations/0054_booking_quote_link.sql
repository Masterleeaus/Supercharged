-- #630/#629: link the canonical confirmed booking to its business quote/visit.
-- Requires forward booking tables and catalogue identity (0052 and 0053), never another booking table.
BEGIN;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS booking_id varchar;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS booking_version integer;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS booking_starts_at timestamptz;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS booking_ends_at timestamptz;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS booking_staff_user_id varchar;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS booking_visit_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS estimates_company_booking_uidx ON public.estimates(company_id,booking_id) WHERE booking_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS estimates_company_booking_visit_uidx ON public.estimates(company_id,booking_visit_id) WHERE booking_visit_id IS NOT NULL;
DO $constraints$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.estimates'::regclass AND conname='estimates_booking_fk') THEN
  ALTER TABLE public.estimates ADD CONSTRAINT estimates_booking_fk FOREIGN KEY(company_id,booking_id) REFERENCES public.chatbot_appointments(company_id,id) ON DELETE RESTRICT;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.estimates'::regclass AND conname='estimates_booking_visit_fk') THEN
  ALTER TABLE public.estimates ADD CONSTRAINT estimates_booking_visit_fk FOREIGN KEY(company_id,booking_visit_id) REFERENCES public.visits(company_id,id) ON DELETE RESTRICT;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.estimates'::regclass AND conname='estimates_booking_snapshot_chk') THEN
  ALTER TABLE public.estimates ADD CONSTRAINT estimates_booking_snapshot_chk CHECK(
   (booking_id IS NULL AND booking_version IS NULL AND booking_starts_at IS NULL AND booking_ends_at IS NULL AND booking_staff_user_id IS NULL AND booking_visit_id IS NULL)
   OR (booking_id IS NOT NULL AND booking_version IS NOT NULL AND booking_version>=1
       AND booking_starts_at IS NOT NULL AND booking_ends_at IS NOT NULL AND booking_ends_at>booking_starts_at
       AND service_id IS NOT NULL AND duration_minutes IS NOT NULL AND duration_minutes BETWEEN 5 AND 480
       AND extract(epoch FROM booking_ends_at-booking_starts_at)=duration_minutes*60
       AND (booking_visit_id IS NULL OR work_order_id IS NOT NULL)));
 END IF;
END $constraints$;
CREATE OR REPLACE FUNCTION public.guard_estimate_booking_link() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE b public.chatbot_appointments%ROWTYPE; v public.visits%ROWTYPE;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.booking_id IS NOT NULL AND (NEW.booking_id,NEW.booking_version,NEW.booking_starts_at,NEW.booking_ends_at,NEW.booking_staff_user_id)
   IS DISTINCT FROM (OLD.booking_id,OLD.booking_version,OLD.booking_starts_at,OLD.booking_ends_at,OLD.booking_staff_user_id) THEN
    RAISE EXCEPTION 'Booking snapshot is immutable' USING ERRCODE='23514';
  END IF;
  IF OLD.booking_visit_id IS NOT NULL AND NEW.booking_visit_id IS DISTINCT FROM OLD.booking_visit_id THEN
   RAISE EXCEPTION 'Booking visit link is immutable' USING ERRCODE='23514';
  END IF;
  IF NEW.booking_id IS NOT NULL AND OLD.booking_id IS NULL AND OLD.status<>'draft' THEN
   RAISE EXCEPTION 'Booking must link to a draft quote' USING ERRCODE='23514';
  END IF;
 END IF;
 IF NEW.booking_id IS NOT NULL THEN
  IF TG_OP='INSERT' OR OLD.booking_id IS NULL THEN
   SELECT * INTO b FROM public.chatbot_appointments WHERE company_id=NEW.company_id AND id=NEW.booking_id FOR UPDATE;
   IF NOT FOUND OR NEW.status<>'draft' OR b.status<>'confirmed' OR b.price_cents IS NULL OR b.currency IS NULL OR b.service_id IS NULL OR b.service_version IS NULL
    OR (NEW.booking_version,NEW.booking_starts_at,NEW.booking_ends_at,NEW.booking_staff_user_id,NEW.subtotal_cents,NEW.currency,NEW.service_id,NEW.service_version)
     IS DISTINCT FROM (b.version,b.starts_at,b.ends_at,b.staff_user_id,b.price_cents,b.currency::text,b.service_id,b.service_version) THEN
    RAISE EXCEPTION 'Confirmed booking snapshot required' USING ERRCODE='23514';
   END IF;
  END IF;
  IF NEW.booking_visit_id IS NOT NULL AND (TG_OP='INSERT' OR OLD.booking_visit_id IS NULL) THEN
   SELECT * INTO v FROM public.visits WHERE company_id=NEW.company_id AND id=NEW.booking_visit_id;
   IF NOT FOUND OR NEW.status<>'approved' OR NEW.work_order_id IS NULL
    OR (v.work_order_id,v.scheduled_start,v.scheduled_end,v.assigned_user_id::text)
     IS DISTINCT FROM (NEW.work_order_id,NEW.booking_starts_at,NEW.booking_ends_at,NEW.booking_staff_user_id) THEN
    RAISE EXCEPTION 'Booking visit must match approved quote job and snapshot' USING ERRCODE='23514';
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS estimate_booking_link_guard ON public.estimates;
CREATE TRIGGER estimate_booking_link_guard BEFORE INSERT OR UPDATE ON public.estimates FOR EACH ROW EXECUTE FUNCTION public.guard_estimate_booking_link();
-- Re-read the final row at commit: the approved-quote conversion writes its
-- job link before creating the visit, but cannot commit without both.
CREATE OR REPLACE FUNCTION public.require_booking_job_visit() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF EXISTS (SELECT 1 FROM public.estimates WHERE company_id=NEW.company_id AND id=NEW.id
  AND booking_id IS NOT NULL AND work_order_id IS NOT NULL AND booking_visit_id IS NULL) THEN
  RAISE EXCEPTION 'Booking job requires a linked visit' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $fn$;
DROP TRIGGER IF EXISTS estimate_booking_job_visit_guard ON public.estimates;
CREATE CONSTRAINT TRIGGER estimate_booking_job_visit_guard AFTER INSERT OR UPDATE ON public.estimates
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.require_booking_job_visit();
COMMIT;
