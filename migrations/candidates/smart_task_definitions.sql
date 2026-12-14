-- #613 candidate: register with #764 run claims after migration-registry coordination.
-- Do not apply to production as an unregistered migration.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Smart Task definitions require restricted desk_app';
 END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.smart_task_heads (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 task_id text NOT NULL CHECK (length(task_id) BETWEEN 1 AND 60 AND task_id ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
 current_version text NOT NULL CHECK (current_version ~ '^(0|[1-9][0-9]{0,8})[.](0|[1-9][0-9]{0,8})[.](0|[1-9][0-9]{0,8})$'),
 owner_user_id varchar NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','active','paused','cancelled')),
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,task_id)
);
CREATE TABLE IF NOT EXISTS public.smart_task_definitions (
 company_id uuid NOT NULL,
 task_id text NOT NULL,
 version text NOT NULL CHECK (version ~ '^(0|[1-9][0-9]{0,8})[.](0|[1-9][0-9]{0,8})[.](0|[1-9][0-9]{0,8})$'),
 definition jsonb NOT NULL CHECK (jsonb_typeof(definition)='object' AND octet_length(definition::text)<=262144
   AND definition->>'id' IS NOT DISTINCT FROM task_id AND definition->>'version' IS NOT DISTINCT FROM version
   AND NOT (definition ?| ARRAY['companyId','ownerUserId','state','templateId'])),
 created_by varchar NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,task_id,version),
 FOREIGN KEY(company_id,task_id) REFERENCES public.smart_task_heads(company_id,task_id) DEFERRABLE INITIALLY DEFERRED
);
DO $fk$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.smart_task_heads'::regclass AND conname='smart_task_head_version_fk') THEN
  ALTER TABLE public.smart_task_heads ADD CONSTRAINT smart_task_head_version_fk
   FOREIGN KEY(company_id,task_id,current_version) REFERENCES public.smart_task_definitions(company_id,task_id,version)
   DEFERRABLE INITIALLY DEFERRED;
 END IF;
END $fk$;
CREATE INDEX IF NOT EXISTS smart_task_heads_active_idx ON public.smart_task_heads(company_id,state);
CREATE OR REPLACE FUNCTION public.guard_smart_task_head() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'draft' OR NEW.current_version<>'1.0.0' OR NEW.revision<>1 THEN
   RAISE EXCEPTION 'Smart Task must start as draft version 1.0.0' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
 END IF;
 IF (NEW.company_id,NEW.task_id,NEW.owner_user_id,NEW.created_at) IS DISTINCT FROM
    (OLD.company_id,OLD.task_id,OLD.owner_user_id,OLD.created_at) OR NEW.revision<>OLD.revision+1 THEN
  RAISE EXCEPTION 'Immutable identity or invalid revision' USING ERRCODE='23514';
 END IF;
 IF NEW.current_version IS DISTINCT FROM OLD.current_version THEN
  IF OLD.state NOT IN ('draft','paused') OR NEW.state<>OLD.state OR
     string_to_array(NEW.current_version,'.')::integer[] <= string_to_array(OLD.current_version,'.')::integer[] THEN
   RAISE EXCEPTION 'Pause task before replacing with a newer version' USING ERRCODE='23514';
  END IF;
 ELSIF NOT ((OLD.state='draft' AND NEW.state IN ('active','cancelled')) OR
            (OLD.state='active' AND NEW.state IN ('paused','cancelled')) OR
            (OLD.state='paused' AND NEW.state IN ('active','cancelled'))) THEN
  RAISE EXCEPTION 'Invalid Smart Task lifecycle transition' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS smart_task_head_guard ON public.smart_task_heads;
CREATE TRIGGER smart_task_head_guard BEFORE INSERT OR UPDATE ON public.smart_task_heads
 FOR EACH ROW EXECUTE FUNCTION public.guard_smart_task_head();
ALTER TABLE public.smart_task_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smart_task_heads FORCE ROW LEVEL SECURITY;
ALTER TABLE public.smart_task_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smart_task_definitions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS smart_task_heads_tenant ON public.smart_task_heads;
CREATE POLICY smart_task_heads_tenant ON public.smart_task_heads FOR ALL TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid);
DROP POLICY IF EXISTS smart_task_definitions_tenant ON public.smart_task_definitions;
CREATE POLICY smart_task_definitions_tenant ON public.smart_task_definitions FOR ALL TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.smart_task_heads,public.smart_task_definitions FROM PUBLIC,desk_app;
GRANT SELECT ON public.smart_task_heads,public.smart_task_definitions TO desk_app;
GRANT INSERT(company_id,task_id,current_version,owner_user_id) ON public.smart_task_heads TO desk_app;
GRANT UPDATE(current_version,state,revision,updated_at) ON public.smart_task_heads TO desk_app;
GRANT INSERT(company_id,task_id,version,definition,created_by) ON public.smart_task_definitions TO desk_app;
COMMIT;
