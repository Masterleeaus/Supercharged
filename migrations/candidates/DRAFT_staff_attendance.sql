-- #1164 candidate only: reserve numbered migration after existing shared claims release.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) OR to_regclass('public.companies') IS NULL THEN
  RAISE EXCEPTION 'Restricted attendance boundary required';
 END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.staff_attendance_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 staff_id text NOT NULL CHECK(length(staff_id) BETWEEN 1 AND 255),
 clock_in_at timestamptz NOT NULL,
 clock_out_at timestamptz,
 voided_at timestamptz,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 UNIQUE(company_id,id),
 UNIQUE(company_id,staff_id,id),
 CHECK(clock_out_at IS NULL OR clock_out_at>clock_in_at),
 CHECK(voided_at IS NULL OR voided_at>=clock_in_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_attendance_one_open ON public.staff_attendance_sessions(company_id,staff_id) WHERE clock_out_at IS NULL AND voided_at IS NULL;
CREATE INDEX IF NOT EXISTS staff_attendance_history ON public.staff_attendance_sessions(company_id,staff_id,clock_in_at);
CREATE TABLE IF NOT EXISTS public.staff_attendance_events (
 company_id uuid NOT NULL,
 actor_id text NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 255),
 staff_id text NOT NULL CHECK(length(staff_id) BETWEEN 1 AND 255),
 session_id uuid NOT NULL,
 command_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('clock_in','clock_out','correct','void')),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 reason text CHECK(length(reason) BETWEEN 1 AND 1000),
 before_state jsonb,
 after_state jsonb NOT NULL CHECK(jsonb_typeof(after_state)='object'),
 recorded_at timestamptz NOT NULL,
 PRIMARY KEY(company_id,actor_id,command_id),
 FOREIGN KEY(company_id,staff_id,session_id) REFERENCES public.staff_attendance_sessions(company_id,staff_id,id) ON DELETE RESTRICT,
 CHECK((action IN ('correct','void') AND reason IS NOT NULL) OR (action IN ('clock_in','clock_out') AND reason IS NULL)),
 CHECK((after_state->>'companyId') IS NOT DISTINCT FROM company_id::text AND (after_state->>'staffId') IS NOT DISTINCT FROM staff_id AND (after_state->>'id') IS NOT DISTINCT FROM session_id::text),
 CHECK((action='clock_in' AND before_state IS NULL) OR (action<>'clock_in' AND before_state IS NOT NULL AND jsonb_typeof(before_state)='object'))
);
CREATE OR REPLACE FUNCTION public.guard_staff_attendance_overlap() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.company_id::text||':attendance:staff:'||NEW.staff_id,0));
 IF NEW.voided_at IS NULL AND EXISTS(SELECT 1 FROM public.staff_attendance_sessions s WHERE s.company_id=NEW.company_id AND s.staff_id=NEW.staff_id AND s.id<>NEW.id AND s.voided_at IS NULL AND s.clock_in_at<coalesce(NEW.clock_out_at,'infinity'::timestamptz) AND coalesce(s.clock_out_at,'infinity'::timestamptz)>NEW.clock_in_at) THEN
  RAISE EXCEPTION 'Attendance sessions overlap' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS staff_attendance_overlap ON public.staff_attendance_sessions;
CREATE TRIGGER staff_attendance_overlap BEFORE INSERT OR UPDATE ON public.staff_attendance_sessions FOR EACH ROW EXECUTE FUNCTION public.guard_staff_attendance_overlap();
CREATE INDEX IF NOT EXISTS staff_attendance_event_history ON public.staff_attendance_events(company_id,staff_id,session_id,recorded_at);
DO $rls$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['staff_attendance_sessions','staff_attendance_events'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_tenant_boundary',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO desk_app USING (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid) WITH CHECK (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid)',t||'_tenant_boundary',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,desk_app',t);
  EXECUTE format('GRANT SELECT,INSERT ON public.%I TO desk_app',t);
 END LOOP;
 GRANT UPDATE(clock_in_at,clock_out_at,voided_at,version) ON public.staff_attendance_sessions TO desk_app;
END $rls$;
CREATE OR REPLACE FUNCTION public.reject_attendance_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN RAISE EXCEPTION 'Attendance events are append-only' USING ERRCODE='42501'; END $fn$;
DROP TRIGGER IF EXISTS attendance_event_immutable ON public.staff_attendance_events;
CREATE TRIGGER attendance_event_immutable BEFORE UPDATE OR DELETE ON public.staff_attendance_events FOR EACH ROW EXECUTE FUNCTION public.reject_attendance_event_mutation();
DROP TRIGGER IF EXISTS attendance_event_no_truncate ON public.staff_attendance_events;
CREATE TRIGGER attendance_event_no_truncate BEFORE TRUNCATE ON public.staff_attendance_events FOR EACH STATEMENT EXECUTE FUNCTION public.reject_attendance_event_mutation();
COMMIT;

