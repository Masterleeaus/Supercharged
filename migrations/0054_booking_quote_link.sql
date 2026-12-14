-- #630/#629: link the canonical confirmed booking to its business quote/visit.
-- Requires forward booking tables and catalogue identity (0052 and 0053), never another booking table.
BEGIN;
-- The operator makes a deliberate tenant-scoped CRM binding, not an
-- automatic identity claim from customer-entered names, emails or phone numbers.
CREATE TABLE IF NOT EXISTS public.chatbot_booking_customer_links (
 company_id uuid NOT NULL,
 booking_id varchar NOT NULL,
 client_id uuid NOT NULL,
 property_id uuid,
 verified_by varchar NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 verified_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,booking_id),
 FOREIGN KEY(company_id,booking_id) REFERENCES public.chatbot_appointments(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,client_id) REFERENCES public.clients(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,client_id,property_id) REFERENCES public.properties(company_id,client_id,id) ON DELETE RESTRICT
);
ALTER TABLE public.chatbot_booking_customer_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chatbot_booking_customer_links FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chatbot_booking_customer_links_read ON public.chatbot_booking_customer_links;
CREATE POLICY chatbot_booking_customer_links_read ON public.chatbot_booking_customer_links
 FOR SELECT TO desk_app USING (company_id = nullif(current_setting('app.company_id',true),'')::uuid);
DROP POLICY IF EXISTS chatbot_booking_customer_links_bind ON public.chatbot_booking_customer_links;
CREATE POLICY chatbot_booking_customer_links_bind ON public.chatbot_booking_customer_links
 FOR INSERT TO desk_app WITH CHECK (
   company_id = nullif(current_setting('app.company_id',true),'')::uuid
   AND coalesce(public.business_actor_role(company_id,verified_by),'') IN ('owner','admin')
 );
REVOKE ALL ON public.chatbot_booking_customer_links FROM PUBLIC, desk_app;
-- Audit evidence is append-only to the runtime role; replay cannot overwrite it.
GRANT SELECT ON public.chatbot_booking_customer_links TO desk_app;
GRANT INSERT(company_id,booking_id,client_id,property_id,verified_by) ON public.chatbot_booking_customer_links TO desk_app;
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
DECLARE b public.chatbot_appointments%ROWTYPE; v public.visits%ROWTYPE; l public.chatbot_booking_customer_links%ROWTYPE;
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
   SELECT * INTO l FROM public.chatbot_booking_customer_links WHERE company_id=NEW.company_id AND booking_id=NEW.booking_id;
   IF NOT FOUND OR (NEW.client_id,NEW.property_id) IS DISTINCT FROM (l.client_id,l.property_id) THEN
    RAISE EXCEPTION 'Verified booking customer required' USING ERRCODE='23514';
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
-- Keep booking and field visit in one transaction, including non-HTTP writers.
-- The quote is the original commercial snapshot, not a live schedule.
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
DROP TRIGGER IF EXISTS chatbot_booking_sync_job_visit ON public.chatbot_appointments;
CREATE TRIGGER chatbot_booking_sync_job_visit AFTER UPDATE OF status,starts_at,ends_at ON public.chatbot_appointments
 FOR EACH ROW WHEN (OLD.status='confirmed' AND (OLD.status,OLD.starts_at,OLD.ends_at)
   IS DISTINCT FROM (NEW.status,NEW.starts_at,NEW.ends_at)) EXECUTE FUNCTION public.sync_booking_job_visit();
COMMIT;
