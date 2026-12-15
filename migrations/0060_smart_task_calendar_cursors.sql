-- #613: persistent activation-bound calendar cursor; apply after definitions and claims.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Calendar cursor requires restricted desk_app';
 END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.smart_task_calendar_cursors (
 company_id uuid NOT NULL,
 task_id text NOT NULL,
 task_version text NOT NULL,
 head_revision integer NOT NULL CHECK(head_revision>0),
 timezone text NOT NULL CHECK(length(timezone) BETWEEN 1 AND 64),
 anchor_date date NOT NULL,
 watermark_ms bigint NOT NULL CHECK(watermark_ms>=0 AND watermark_ms<253402214400000),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(company_id,task_id,head_revision),
 FOREIGN KEY(company_id,task_id,task_version)
  REFERENCES public.smart_task_definitions(company_id,task_id,version) ON DELETE RESTRICT
);
CREATE OR REPLACE FUNCTION public.guard_smart_task_calendar_cursor() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE h public.smart_task_heads%ROWTYPE;
BEGIN
 SELECT * INTO h FROM public.smart_task_heads
  WHERE company_id=NEW.company_id AND task_id=NEW.task_id FOR SHARE;
 IF NOT FOUND OR h.state<>'active' OR h.revision<>NEW.head_revision OR h.current_version<>NEW.task_version THEN
  RAISE EXCEPTION 'Calendar cursor requires current active head' USING ERRCODE='23514';
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.revision<>1 OR NEW.watermark_ms<>floor(extract(epoch FROM h.updated_at)*1000)::bigint
   OR NEW.anchor_date<>(h.updated_at AT TIME ZONE NEW.timezone)::date THEN
   RAISE EXCEPTION 'Invalid activation anchor' USING ERRCODE='23514';
  END IF;
 ELSE
  IF (NEW.company_id,NEW.task_id,NEW.task_version,NEW.head_revision,NEW.timezone,NEW.anchor_date)
   IS DISTINCT FROM (OLD.company_id,OLD.task_id,OLD.task_version,OLD.head_revision,OLD.timezone,OLD.anchor_date)
   OR NEW.revision<>OLD.revision+1 OR NEW.watermark_ms<=OLD.watermark_ms
   OR NEW.watermark_ms-OLD.watermark_ms>2678400000
   OR NEW.watermark_ms>floor(extract(epoch FROM clock_timestamp())*1000)::bigint THEN
   RAISE EXCEPTION 'Invalid calendar cursor advance' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS smart_task_calendar_cursor_guard ON public.smart_task_calendar_cursors;
CREATE TRIGGER smart_task_calendar_cursor_guard BEFORE INSERT OR UPDATE ON public.smart_task_calendar_cursors
 FOR EACH ROW EXECUTE FUNCTION public.guard_smart_task_calendar_cursor();
ALTER TABLE public.smart_task_calendar_cursors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smart_task_calendar_cursors FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS smart_task_calendar_cursors_tenant ON public.smart_task_calendar_cursors;
CREATE POLICY smart_task_calendar_cursors_tenant ON public.smart_task_calendar_cursors FOR ALL TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.smart_task_calendar_cursors FROM PUBLIC,desk_app;
GRANT SELECT ON public.smart_task_calendar_cursors TO desk_app;
GRANT INSERT(company_id,task_id,task_version,head_revision,timezone,anchor_date,watermark_ms) ON public.smart_task_calendar_cursors TO desk_app;
GRANT UPDATE(watermark_ms,revision) ON public.smart_task_calendar_cursors TO desk_app;
COMMIT;
