-- #630: retain prior commercial evidence, one successor per booking version.
BEGIN;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS supersedes_quote_id uuid;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.estimates'::regclass AND conname='estimates_predecessor_fk') THEN
  ALTER TABLE public.estimates ADD CONSTRAINT estimates_predecessor_fk FOREIGN KEY(company_id,supersedes_quote_id) REFERENCES public.estimates(company_id,id) ON DELETE RESTRICT;
 END IF;
END $guard$;
-- Keep the old index NAME so replay of 0054 does not recreate its old shape.
DROP INDEX IF EXISTS public.estimates_company_booking_uidx;
CREATE UNIQUE INDEX estimates_company_booking_uidx ON public.estimates(company_id,booking_id,booking_version) WHERE booking_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS estimates_booking_single_job_uidx ON public.estimates(company_id,booking_id) WHERE booking_id IS NOT NULL AND work_order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS estimates_single_successor_uidx ON public.estimates(company_id,supersedes_quote_id) WHERE supersedes_quote_id IS NOT NULL;
CREATE OR REPLACE FUNCTION public.guard_booking_quote_reissue() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE b public.chatbot_appointments%ROWTYPE; prior public.estimates%ROWTYPE; l public.chatbot_booking_customer_links%ROWTYPE; new_link boolean; advance boolean;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.booking_id IS NOT NULL AND NEW.supersedes_quote_id IS DISTINCT FROM OLD.supersedes_quote_id THEN
   RAISE EXCEPTION 'Booking quote predecessor is immutable' USING ERRCODE='23514';
  END IF;
  new_link:=OLD.booking_id IS NULL AND NEW.booking_id IS NOT NULL;
  advance:=(OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('sent','approved')) OR (OLD.work_order_id IS NULL AND NEW.work_order_id IS NOT NULL);
 ELSE
  new_link:=NEW.booking_id IS NOT NULL; advance:=false;
 END IF;
 IF NEW.booking_id IS NULL THEN
  IF NEW.supersedes_quote_id IS NOT NULL THEN RAISE EXCEPTION 'Predecessor requires booking' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NOT new_link AND NOT advance THEN RETURN NEW; END IF;
 -- API holds booking before quote; direct writers fail rather than reverse lock order.
 SELECT * INTO b FROM public.chatbot_appointments WHERE company_id=NEW.company_id AND id=NEW.booking_id FOR UPDATE NOWAIT;
 IF NOT FOUND OR b.status<>'confirmed' OR
  (NEW.booking_version,NEW.booking_starts_at,NEW.booking_ends_at,NEW.booking_staff_user_id,NEW.service_id,NEW.service_version,NEW.subtotal_cents,NEW.currency)
   IS DISTINCT FROM (b.version,b.starts_at,b.ends_at,b.staff_user_id,b.service_id,b.service_version,b.price_cents,b.currency::text)
 THEN RAISE EXCEPTION 'Booking quote requires reconciliation' USING ERRCODE='23514'; END IF;
 SELECT * INTO l FROM public.chatbot_booking_customer_links WHERE company_id=NEW.company_id AND booking_id=NEW.booking_id;
 IF NOT FOUND OR (NEW.client_id,NEW.property_id) IS DISTINCT FROM (l.client_id,l.property_id) THEN
  RAISE EXCEPTION 'Booking customer requires reconciliation' USING ERRCODE='23514';
 END IF;
 IF new_link THEN
  SELECT * INTO prior FROM public.estimates WHERE company_id=NEW.company_id AND booking_id=NEW.booking_id AND id<>NEW.id ORDER BY booking_version DESC LIMIT 1;
  IF FOUND THEN
   IF NEW.supersedes_quote_id IS DISTINCT FROM prior.id OR NEW.booking_version<=prior.booking_version OR
     EXISTS(SELECT 1 FROM public.estimates WHERE company_id=NEW.company_id AND booking_id=NEW.booking_id AND work_order_id IS NOT NULL)
   THEN RAISE EXCEPTION 'Booking quote requires reconciliation' USING ERRCODE='23514'; END IF;
  ELSIF NEW.supersedes_quote_id IS NOT NULL THEN
   RAISE EXCEPTION 'Booking quote predecessor unavailable' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
EXCEPTION WHEN lock_not_available THEN
 RAISE EXCEPTION 'Booking quote requires reconciliation' USING ERRCODE='40001';
END $fn$;
DROP TRIGGER IF EXISTS estimate_booking_00_reissue_guard ON public.estimates;
CREATE TRIGGER estimate_booking_00_reissue_guard BEFORE INSERT OR UPDATE ON public.estimates FOR EACH ROW EXECUTE FUNCTION public.guard_booking_quote_reissue();
CREATE OR REPLACE FUNCTION public.sync_booking_job_visit() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE linked_job uuid; linked_visit uuid; job_status text; v public.visits%ROWTYPE;
BEGIN
 SELECT work_order_id,booking_visit_id INTO linked_job,linked_visit
 FROM public.estimates WHERE company_id=NEW.company_id AND booking_id=NEW.id AND work_order_id IS NOT NULL;
 IF NOT FOUND OR linked_job IS NULL THEN RETURN NULL; END IF;

 -- Handoff already holds the booking row first. Job/visit writes use job → visit.
 SELECT status INTO job_status FROM public.work_orders
 WHERE company_id=NEW.company_id AND id=linked_job FOR UPDATE;
 IF NOT FOUND OR job_status <> 'scheduled' OR linked_visit IS NULL THEN
  RAISE EXCEPTION 'Linked visit requires staff review' USING ERRCODE='PZ001';
 END IF;
 SELECT * INTO v FROM public.visits WHERE company_id=NEW.company_id
  AND work_order_id=linked_job AND id=linked_visit FOR UPDATE NOWAIT;
 IF NOT FOUND OR v.status <> 'scheduled'
  OR (v.scheduled_start,v.scheduled_end) IS DISTINCT FROM (OLD.starts_at,OLD.ends_at)
  OR NEW.status NOT IN ('confirmed','cancelled')
  OR (NEW.status='confirmed' AND NEW.ends_at-NEW.starts_at <> OLD.ends_at-OLD.starts_at)
  OR EXISTS (SELECT 1 FROM public.visits WHERE company_id=NEW.company_id AND work_order_id=linked_job
    AND (status IN ('arrived','in_progress','completed') OR arrived_at IS NOT NULL OR completed_at IS NOT NULL)) THEN
  RAISE EXCEPTION 'Linked visit requires staff review' USING ERRCODE='PZ001';
 END IF;

 IF NEW.status='cancelled' THEN
  UPDATE public.visits SET status='cancelled',updated_at=now()
  WHERE company_id=NEW.company_id AND work_order_id=linked_job AND id=linked_visit;
 ELSE
  UPDATE public.visits SET scheduled_start=NEW.starts_at,scheduled_end=NEW.ends_at,updated_at=now()
  WHERE company_id=NEW.company_id AND work_order_id=linked_job AND id=linked_visit;
 END IF;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'Linked visit requires staff review' USING ERRCODE='PZ001';
 END IF;
 RETURN NULL;
EXCEPTION WHEN lock_not_available THEN
 -- Direct SQL may already hold the visit while waiting for the job. Roll back and retry rather than deadlock.
 RAISE EXCEPTION 'Linked visit is being updated' USING ERRCODE='PZ002';
END $fn$;
COMMIT;
