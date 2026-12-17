-- Do not erase any successor or historical approval.
BEGIN;
DO $guard$ BEGIN
 IF EXISTS(SELECT 1 FROM public.estimates WHERE supersedes_quote_id IS NOT NULL)
 OR EXISTS(SELECT 1 FROM public.estimates WHERE booking_id IS NOT NULL GROUP BY company_id,booking_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'Booking successors exist: preserve business history and roll forward'; END IF;
END $guard$;
DROP TRIGGER IF EXISTS estimate_booking_00_reissue_guard ON public.estimates;
DROP FUNCTION IF EXISTS public.guard_booking_quote_reissue();
DROP INDEX IF EXISTS public.estimates_booking_single_job_uidx;
DROP INDEX IF EXISTS public.estimates_single_successor_uidx;
DROP INDEX IF EXISTS public.estimates_company_booking_uidx;
CREATE UNIQUE INDEX estimates_company_booking_uidx ON public.estimates(company_id,booking_id) WHERE booking_id IS NOT NULL;
ALTER TABLE public.estimates DROP CONSTRAINT IF EXISTS estimates_predecessor_fk;
ALTER TABLE public.estimates DROP COLUMN IF EXISTS supersedes_quote_id;
CREATE OR REPLACE FUNCTION public.sync_booking_job_visit() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE linked_job uuid; linked_visit uuid; job_status text; v public.visits%ROWTYPE;
BEGIN
 SELECT work_order_id,booking_visit_id INTO linked_job,linked_visit
 FROM public.estimates WHERE company_id=NEW.company_id AND booking_id=NEW.id;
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
