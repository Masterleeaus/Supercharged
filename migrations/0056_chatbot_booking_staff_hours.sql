-- Issue #630 (Scheduled map, scenario 10): each staff member's own weekly hours and time off.
--
-- chatbot_booking_staff_hours     one row per (company, staff member): a timezone and the same weekly hours JSON a
--                                 calendar uses ({"mon": {"enabled": true, "start": "09:00", "end": "17:00"}, ...}).
--                                 With a row, a booking with that person must fit their hours as well as the
--                                 calendar's; a day that is missing or switched off offers no time. Without a row,
--                                 only the calendar's hours apply (the behaviour before this file).
-- chatbot_booking_staff_time_off  leave, days off and other blocked time for one staff member. Always blocks.
--
-- The booking service enforces both when it offers, books, confirms or moves a booking. The database keeps the rows
-- inside one company and limits writers to active staff of that company, as 0052 does for bookings.
-- Runs after 0052 (chatbot_booking_staff_is_active). 0054 booking quote link and 0055 fresh-install parity precede this migration.
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.chatbot_booking_staff_is_active(uuid, text)') IS NULL THEN
  RAISE EXCEPTION '0056 needs chatbot_booking_staff_is_active (0052)';
 END IF;
END $guard$;

CREATE TABLE IF NOT EXISTS chatbot_booking_staff_hours (
  company_id    uuid        NOT NULL,
  staff_user_id varchar     NOT NULL,
  timezone      text        NOT NULL,
  availability  jsonb       NOT NULL,
  version       integer     NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_booking_staff_hours_pk PRIMARY KEY (company_id, staff_user_id),
  CONSTRAINT chatbot_booking_staff_hours_staff_user_fk
    FOREIGN KEY (staff_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chatbot_booking_staff_hours_timezone_chk CHECK (length(timezone) BETWEEN 1 AND 64),
  CONSTRAINT chatbot_booking_staff_hours_availability_chk CHECK (jsonb_typeof(availability) = 'object'),
  CONSTRAINT chatbot_booking_staff_hours_version_chk CHECK (version > 0)
);

CREATE TABLE IF NOT EXISTS chatbot_booking_staff_time_off (
  id            varchar     PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid        NOT NULL,
  staff_user_id varchar     NOT NULL,
  starts_at     timestamptz NOT NULL,
  ends_at       timestamptz NOT NULL,
  reason        text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_booking_staff_time_off_staff_user_fk
    FOREIGN KEY (staff_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chatbot_booking_staff_time_off_range_chk CHECK (ends_at > starts_at),
  -- One entry covers at most a year; longer absences are entered again.
  CONSTRAINT chatbot_booking_staff_time_off_length_chk CHECK (ends_at - starts_at <= interval '366 days'),
  CONSTRAINT chatbot_booking_staff_time_off_reason_chk CHECK (reason IS NULL OR length(reason) <= 500)
);

CREATE UNIQUE INDEX IF NOT EXISTS chatbot_booking_staff_time_off_company_id_uidx
  ON chatbot_booking_staff_time_off (company_id, id);
CREATE INDEX IF NOT EXISTS chatbot_booking_staff_time_off_staff_idx
  ON chatbot_booking_staff_time_off (company_id, staff_user_id, starts_at);

-- Who a row belongs to never changes, and the app role may only write rows for active staff of its company.
CREATE OR REPLACE FUNCTION public.chatbot_booking_staff_hours_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP = 'UPDATE' AND (NEW.company_id, NEW.staff_user_id) IS DISTINCT FROM (OLD.company_id, OLD.staff_user_id) THEN
  RAISE EXCEPTION 'Staff hours owner is immutable' USING ERRCODE = '23514';
 END IF;
 IF current_user = 'desk_app' AND NOT public.chatbot_booking_staff_is_active(NEW.company_id, NEW.staff_user_id) THEN
  RAISE EXCEPTION 'Active staff membership required' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS chatbot_booking_staff_hours_guard ON chatbot_booking_staff_hours;
CREATE TRIGGER chatbot_booking_staff_hours_guard BEFORE INSERT OR UPDATE ON chatbot_booking_staff_hours
 FOR EACH ROW EXECUTE FUNCTION public.chatbot_booking_staff_hours_guard();

CREATE OR REPLACE FUNCTION public.chatbot_booking_staff_time_off_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP = 'UPDATE'
  AND (NEW.id, NEW.company_id, NEW.staff_user_id) IS DISTINCT FROM (OLD.id, OLD.company_id, OLD.staff_user_id) THEN
  RAISE EXCEPTION 'Time off owner is immutable' USING ERRCODE = '23514';
 END IF;
 IF current_user = 'desk_app' AND NOT public.chatbot_booking_staff_is_active(NEW.company_id, NEW.staff_user_id) THEN
  RAISE EXCEPTION 'Active staff membership required' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS chatbot_booking_staff_time_off_guard ON chatbot_booking_staff_time_off;
CREATE TRIGGER chatbot_booking_staff_time_off_guard BEFORE INSERT OR UPDATE ON chatbot_booking_staff_time_off
 FOR EACH ROW EXECUTE FUNCTION public.chatbot_booking_staff_time_off_guard();

-- ---------- Row-level security, as 0052 ----------
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Staff hours RLS requires restricted desk_app (migration 0018a)';
 END IF;
END $guard$;

DO $rls$
DECLARE
 t text;
 app_role text := current_user;
 company_expr text := 'company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid';
BEGIN
 FOREACH t IN ARRAY ARRAY['chatbot_booking_staff_hours', 'chatbot_booking_staff_time_off'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_tenant_boundary', t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO desk_app USING (%s) WITH CHECK (%s)',
   t || '_tenant_boundary', t, company_expr, company_expr);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_app_role_access', t);
  IF app_role <> 'desk_app' THEN
   EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO %I USING (true) WITH CHECK (true)',
    t || '_app_role_access', t, app_role);
  END IF;
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO desk_app', t);
 END LOOP;
END $rls$;

COMMIT;
