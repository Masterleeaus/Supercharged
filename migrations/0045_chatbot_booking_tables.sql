-- ============================================================
-- Migration 0044: the booking tables, with the fields the Scheduled move needs (issue #630).
--
-- The booking service (server/modules/chatbot/bookings/) has used these tables in Drizzle
-- (server/modules/chatbot/db/bookings.ts) since the chatbot import, but no reviewed migration created
-- them: only server/modules/chatbot/db/migrations-draft/0000 and 0001 did. This file promotes those two
-- drafts unchanged and adds what docs/AI_EXECUTION/SCHEDULED_MIGRATION_MAP.md lists as missing.
--
-- Decision (issue #630, owner IO 2026-12-14 "Yes, you add them"): the chatbot booking tables are the
-- canonical booking tables for the first release. The legacy user-scoped appointments table is not used.
--
-- Promoted from the drafts:
--   chatbot_booking_calendars, chatbot_appointments, chatbot_booking_reminders, chatbot_booking_settings,
--   and the chatbot_appointments_no_overlap EXCLUDE constraint (two confirmed bookings on one calendar
--   cannot overlap, buffer included).
-- New on chatbot_appointments:
--   staff_user_id   the staff member (a users row) the booking is with. Nullable: a calendar-only booking.
--   price_cents     price worked out on the server, in cents, with currency (ISO 4217). Both or neither.
--   version         starts at 1 and goes up on every change, so a stale cancel or reschedule is refused.
--   cancelled_by    customer, owner or system; with cancelled_at. Only a cancelled booking may carry them.
-- New tables:
--   chatbot_booking_requests  the repeat-request ledger. One row per (company, operation, actor, key).
--                             request_hash is the sha256 of the canonical request, so the same key with a
--                             different request is a conflict, not a replay.
--   chatbot_booking_holds     a short hold on a time while a customer finishes booking (60 to 1800 seconds).
--                             released_at is set when the hold is turned into a booking or let go.
--
-- Not here: the booking-assistant columns on chatbots (they belong in shared/schema.ts) and per-staff
-- overlap (the service locks per staff; the database guard stays per calendar).
--
-- Row-level security: the same shape as 0031 (tenant boundary for desk_app, full access for the role that
-- runs this file, grants to desk_app). 0031 skipped these tables where they did not exist yet.
--
-- Idempotent (IF NOT EXISTS, guarded constraint and policy steps). Reversal: 0045_chatbot_booking_tables.down.sql.
-- ============================================================
BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------- Promoted from migrations-draft/0000_bookings_tables.sql ----------

CREATE TABLE IF NOT EXISTS chatbot_booking_calendars (
  id              varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      uuid    NOT NULL,
  calendar_number serial  NOT NULL,
  name            varchar(255) NOT NULL,
  timezone        varchar(64) NOT NULL DEFAULT 'UTC',
  availability    jsonb,
  buffer_minutes  integer NOT NULL DEFAULT 0,
  created_at      timestamp NOT NULL DEFAULT now(),
  updated_at      timestamp NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_booking_calendars_buffer_chk CHECK (buffer_minutes >= 0 AND buffer_minutes <= 240)
);

CREATE UNIQUE INDEX IF NOT EXISTS chatbot_booking_calendars_company_id_uidx
  ON chatbot_booking_calendars (company_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS chatbot_booking_calendars_company_number_uidx
  ON chatbot_booking_calendars (company_id, calendar_number);

CREATE TABLE IF NOT EXISTS chatbot_appointments (
  id               varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid    NOT NULL,
  calendar_id      varchar NOT NULL,
  conversation_id  varchar,
  customer_name    varchar(255) NOT NULL,
  customer_email   varchar(254),
  customer_phone   varchar(16),
  starts_at        timestamptz NOT NULL,
  ends_at          timestamptz NOT NULL,
  blocked_range    tstzrange,
  status           varchar(16) NOT NULL DEFAULT 'confirmed',
  status_reason    varchar(500),
  metadata         jsonb,
  created_at       timestamp NOT NULL DEFAULT now(),
  updated_at       timestamp NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_appointments_company_calendar_fk
    FOREIGN KEY (company_id, calendar_id) REFERENCES chatbot_booking_calendars (company_id, id),
  -- Nullable column: MATCH SIMPLE skips this foreign key when conversation_id is null.
  CONSTRAINT chatbot_appointments_company_conversation_fk
    FOREIGN KEY (company_id, conversation_id) REFERENCES chatbot_conversations (company_id, id),
  CONSTRAINT chatbot_appointments_status_chk CHECK (status IN ('confirmed', 'waitlisted', 'cancelled')),
  CONSTRAINT chatbot_appointments_range_chk CHECK (ends_at > starts_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS chatbot_appointments_company_id_uidx
  ON chatbot_appointments (company_id, id);
-- Layer 1 of the double-booking guard. Same start, same calendar, both confirmed: rejected.
CREATE UNIQUE INDEX IF NOT EXISTS chatbot_appointments_confirmed_start_uidx
  ON chatbot_appointments (company_id, calendar_id, starts_at) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS chatbot_appointments_company_calendar_time_idx
  ON chatbot_appointments (company_id, calendar_id, starts_at);

CREATE TABLE IF NOT EXISTS chatbot_booking_reminders (
  id             varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid    NOT NULL,
  appointment_id varchar NOT NULL,
  channel        varchar(16) NOT NULL,
  send_at        timestamptz NOT NULL,
  status         varchar(16) NOT NULL DEFAULT 'queued',
  created_at     timestamp NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_booking_reminders_company_appointment_fk
    FOREIGN KEY (company_id, appointment_id) REFERENCES chatbot_appointments (company_id, id)
);

CREATE INDEX IF NOT EXISTS chatbot_booking_reminders_due_idx
  ON chatbot_booking_reminders (company_id, status, send_at);

-- One row per company. Token columns: all null (no token), or the legacy three-column form, or the
-- versioned string form (see bookings/secret-box.ts).
CREATE TABLE IF NOT EXISTS chatbot_booking_settings (
  id                           varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id                   uuid    NOT NULL,
  calendly_token_iv            varchar(32),
  calendly_token_tag           varchar(32),
  calendly_token_ciphertext    text,
  booking_assistant_conditions jsonb,
  created_at                   timestamp NOT NULL DEFAULT now(),
  updated_at                   timestamp NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_booking_settings_token_chk CHECK (
    ((calendly_token_iv IS NULL) = (calendly_token_tag IS NULL))
    AND (calendly_token_ciphertext IS NOT NULL OR calendly_token_iv IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS chatbot_booking_settings_company_uidx
  ON chatbot_booking_settings (company_id);

-- ---------- Promoted from migrations-draft/0001_bookings_exclusion.sql ----------
-- Layer 2 of the double-booking guard. blocked_range includes the calendar buffer; the guard trigger below derives it.
DO $excl$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chatbot_appointments_no_overlap') THEN
  ALTER TABLE chatbot_appointments
   ADD CONSTRAINT chatbot_appointments_no_overlap
   EXCLUDE USING gist (company_id WITH =, calendar_id WITH =, blocked_range WITH &&)
   WHERE (status = 'confirmed');
 END IF;
END $excl$;

-- ---------- New booking fields (issue #630) ----------

ALTER TABLE chatbot_appointments ADD COLUMN IF NOT EXISTS staff_user_id varchar;
ALTER TABLE chatbot_appointments ADD COLUMN IF NOT EXISTS price_cents integer;
ALTER TABLE chatbot_appointments ADD COLUMN IF NOT EXISTS currency char(3);
ALTER TABLE chatbot_appointments ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
ALTER TABLE chatbot_appointments ADD COLUMN IF NOT EXISTS cancelled_by varchar(16);
ALTER TABLE chatbot_appointments ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

DO $cols$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chatbot_appointments_staff_user_fk') THEN
  ALTER TABLE chatbot_appointments ADD CONSTRAINT chatbot_appointments_staff_user_fk
   FOREIGN KEY (staff_user_id) REFERENCES users (id) ON DELETE SET NULL;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chatbot_appointments_price_chk') THEN
  ALTER TABLE chatbot_appointments ADD CONSTRAINT chatbot_appointments_price_chk CHECK (
   (price_cents IS NULL) = (currency IS NULL)
   AND (price_cents IS NULL OR (price_cents >= 0 AND price_cents <= 100000000))
   AND (currency IS NULL OR currency ~ '^[A-Z]{3}$'));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chatbot_appointments_version_chk') THEN
  ALTER TABLE chatbot_appointments ADD CONSTRAINT chatbot_appointments_version_chk CHECK (version >= 1);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chatbot_appointments_cancelled_chk') THEN
  ALTER TABLE chatbot_appointments ADD CONSTRAINT chatbot_appointments_cancelled_chk CHECK (
   (cancelled_by IS NULL OR cancelled_by IN ('customer', 'owner', 'system'))
   AND ((cancelled_by IS NULL AND cancelled_at IS NULL) OR status = 'cancelled'));
 END IF;
END $cols$;

CREATE INDEX IF NOT EXISTS chatbot_appointments_company_staff_time_idx
  ON chatbot_appointments (company_id, staff_user_id, starts_at) WHERE staff_user_id IS NOT NULL;

-- Repeat-request ledger. Separate key spaces for create, reschedule and cancel, bound to the actor.
CREATE TABLE IF NOT EXISTS chatbot_booking_requests (
  company_id      uuid         NOT NULL,
  operation       varchar(16)  NOT NULL,
  actor           varchar(128) NOT NULL,
  idempotency_key varchar(100) NOT NULL,
  request_hash    char(64)     NOT NULL,
  appointment_id  varchar      NOT NULL,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, operation, actor, idempotency_key),
  CONSTRAINT chatbot_booking_requests_operation_chk CHECK (operation IN ('create', 'reschedule', 'cancel')),
  CONSTRAINT chatbot_booking_requests_key_chk CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  CONSTRAINT chatbot_booking_requests_hash_chk CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chatbot_booking_requests_company_appointment_fk
    FOREIGN KEY (company_id, appointment_id) REFERENCES chatbot_appointments (company_id, id) ON DELETE CASCADE
);

-- Short holds. Live holds (released_at null, expires_at in the future) block slots in the service.
CREATE TABLE IF NOT EXISTS chatbot_booking_holds (
  id            varchar     PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid        NOT NULL,
  calendar_id   varchar     NOT NULL,
  staff_user_id varchar,
  starts_at     timestamptz NOT NULL,
  ends_at       timestamptz NOT NULL,
  expires_at    timestamptz NOT NULL,
  released_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_booking_holds_company_calendar_fk
    FOREIGN KEY (company_id, calendar_id) REFERENCES chatbot_booking_calendars (company_id, id),
  CONSTRAINT chatbot_booking_holds_staff_user_fk
    FOREIGN KEY (staff_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chatbot_booking_holds_range_chk CHECK (ends_at > starts_at),
  CONSTRAINT chatbot_booking_holds_ttl_chk CHECK (
    expires_at >= created_at + interval '60 seconds' AND expires_at <= created_at + interval '1800 seconds')
);

CREATE UNIQUE INDEX IF NOT EXISTS chatbot_booking_holds_company_id_uidx
  ON chatbot_booking_holds (company_id, id);
CREATE INDEX IF NOT EXISTS chatbot_booking_holds_live_idx
  ON chatbot_booking_holds (company_id, calendar_id, expires_at) WHERE released_at IS NULL;

-- ---------- Fail-closed overlap range and staff checks (review on #649) ----------
-- The database derives blocked_range itself, so a writer that leaves it out (or sends NULL, an empty or short range)
-- cannot slip a confirmed booking past the no-overlap constraint. The calendar row is locked (FOR SHARE) while the
-- range is worked out, so its buffer cannot change under the write. The range is kept as booked unless the time,
-- calendar or status changes, so a later buffer change never blocks an unrelated edit.

-- Same-company, active staff only. Mirrors 0049's business_staff_is_active, kept here so this file has no forward
-- dependency on a later migration. SECURITY DEFINER: desk_app gets no direct access to users or memberships.
CREATE OR REPLACE FUNCTION public.chatbot_booking_staff_is_active(p_company uuid, p_user text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $fn$
BEGIN
 IF p_company IS NULL OR p_user IS NULL
  OR p_company IS DISTINCT FROM nullif(current_setting('app.company_id', true), '')::uuid THEN
  RETURN false;
 END IF;
 PERFORM 1 FROM public.user_company_memberships m JOIN public.users u ON u.id = m.user_id
 WHERE m.company_id = p_company AND m.user_id = p_user AND u.is_active IS TRUE AND u.is_deleted IS FALSE
 FOR SHARE OF m, u;
 RETURN FOUND;
END $fn$;
REVOKE ALL ON FUNCTION public.chatbot_booking_staff_is_active(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chatbot_booking_staff_is_active(uuid, text) TO desk_app;

CREATE OR REPLACE FUNCTION public.chatbot_appointment_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE
 buffer_mins integer;
 needs_range boolean;
BEGIN
 IF TG_OP = 'UPDATE' AND (NEW.id, NEW.company_id) IS DISTINCT FROM (OLD.id, OLD.company_id) THEN
  RAISE EXCEPTION 'Booking identity is immutable' USING ERRCODE = '23514';
 END IF;
 IF NEW.starts_at IS NULL OR NEW.ends_at IS NULL OR NEW.ends_at <= NEW.starts_at THEN
  RAISE EXCEPTION 'Booking must end after it starts' USING ERRCODE = '23514';
 END IF;
 needs_range := TG_OP = 'INSERT'
  OR (NEW.starts_at, NEW.ends_at, NEW.calendar_id, NEW.status)
     IS DISTINCT FROM (OLD.starts_at, OLD.ends_at, OLD.calendar_id, OLD.status)
  OR OLD.blocked_range IS NULL OR isempty(OLD.blocked_range)
  OR lower_inf(OLD.blocked_range) OR upper_inf(OLD.blocked_range)
  OR NOT OLD.blocked_range @> tstzrange(NEW.starts_at, NEW.ends_at, '[)');
 IF needs_range THEN
  SELECT c.buffer_minutes INTO buffer_mins FROM public.chatbot_booking_calendars c
  WHERE c.company_id = NEW.company_id AND c.id = NEW.calendar_id FOR SHARE;
  IF NOT FOUND THEN
   RAISE EXCEPTION 'Booking calendar not found' USING ERRCODE = '23503';
  END IF;
  NEW.blocked_range := tstzrange(NEW.starts_at - make_interval(mins => buffer_mins),
                                 NEW.ends_at + make_interval(mins => buffer_mins), '[)');
 ELSE
  NEW.blocked_range := OLD.blocked_range;
 END IF;
 IF current_user = 'desk_app' AND NEW.staff_user_id IS NOT NULL AND NEW.status <> 'cancelled'
  AND (TG_OP = 'INSERT' OR (NEW.staff_user_id, NEW.status) IS DISTINCT FROM (OLD.staff_user_id, OLD.status))
  AND NOT public.chatbot_booking_staff_is_active(NEW.company_id, NEW.staff_user_id) THEN
  RAISE EXCEPTION 'Active staff membership required' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS chatbot_appointments_guard ON chatbot_appointments;
CREATE TRIGGER chatbot_appointments_guard BEFORE INSERT OR UPDATE ON chatbot_appointments
 FOR EACH ROW EXECUTE FUNCTION public.chatbot_appointment_guard();

CREATE OR REPLACE FUNCTION public.chatbot_booking_hold_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP = 'UPDATE' AND (NEW.id, NEW.company_id) IS DISTINCT FROM (OLD.id, OLD.company_id) THEN
  RAISE EXCEPTION 'Hold identity is immutable' USING ERRCODE = '23514';
 END IF;
 IF current_user = 'desk_app' AND NEW.staff_user_id IS NOT NULL AND NEW.released_at IS NULL
  AND (TG_OP = 'INSERT' OR NEW.staff_user_id IS DISTINCT FROM OLD.staff_user_id)
  AND NOT public.chatbot_booking_staff_is_active(NEW.company_id, NEW.staff_user_id) THEN
  RAISE EXCEPTION 'Active staff membership required' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS chatbot_booking_holds_guard ON chatbot_booking_holds;
CREATE TRIGGER chatbot_booking_holds_guard BEFORE INSERT OR UPDATE ON chatbot_booking_holds
 FOR EACH ROW EXECUTE FUNCTION public.chatbot_booking_hold_guard();

-- Reconcile rows written before this file (for example from the drafts): the touch below makes the trigger
-- derive a missing, empty, unbounded or short range. If two confirmed bookings then overlap, the no-overlap
-- constraint stops this migration: such rows are not repaired by guesswork.
UPDATE chatbot_appointments SET updated_at = updated_at
 WHERE blocked_range IS NULL OR isempty(blocked_range) OR lower_inf(blocked_range) OR upper_inf(blocked_range)
  OR NOT blocked_range @> tstzrange(starts_at, ends_at, '[)');

DO $range$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chatbot_appointments_blocked_range_chk') THEN
  ALTER TABLE chatbot_appointments ADD CONSTRAINT chatbot_appointments_blocked_range_chk CHECK (
   blocked_range IS NOT NULL AND NOT isempty(blocked_range)
   AND NOT lower_inf(blocked_range) AND NOT upper_inf(blocked_range)
   AND blocked_range @> tstzrange(starts_at, ends_at, '[)')) NOT VALID;
 END IF;
END $range$;
ALTER TABLE chatbot_appointments VALIDATE CONSTRAINT chatbot_appointments_blocked_range_chk;

-- ---------- Row-level security, as 0031 ----------
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Booking tables RLS requires restricted desk_app (migration 0018a)';
 END IF;
END $guard$;

GRANT USAGE ON SCHEMA public TO desk_app;

DO $rls$
DECLARE
 t text;
 app_role text := current_user;
 company_expr text := 'company_id = nullif(current_setting(''app.company_id'', true), '''')::uuid';
BEGIN
 FOREACH t IN ARRAY ARRAY[
  'chatbot_booking_calendars', 'chatbot_appointments', 'chatbot_booking_reminders',
  'chatbot_booking_settings', 'chatbot_booking_requests', 'chatbot_booking_holds'
 ] LOOP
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
 -- calendar_number is a serial; desk_app inserts need the sequence.
 EXECUTE 'GRANT USAGE ON SEQUENCE public.chatbot_booking_calendars_calendar_number_seq TO desk_app';
END $rls$;

COMMIT;
