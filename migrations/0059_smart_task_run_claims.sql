-- #613: durable Smart Task firing identities and checkpoints.
-- Stores immutable hashed firing identity and small checkpoint metadata; no facts, message bodies or model output.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'smart_task_run_claims requires restricted desk_app';
 END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.smart_task_run_claims (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 run_key text NOT NULL CHECK (run_key ~ '^[0-9a-f]{64}$'),
 task_id text NOT NULL CHECK (length(task_id) BETWEEN 1 AND 60 AND task_id ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
 task_version text NOT NULL CHECK (length(task_version) BETWEEN 1 AND 64 AND task_version ~ '^[0-9]+[.][0-9]+[.][0-9]+$'),
 phase text NOT NULL DEFAULT 'ready' CHECK (phase IN ('ready','executing','awaiting_approval','completed','failed','cancelled','uncertain')),
 next_step integer NOT NULL DEFAULT 0 CHECK (next_step BETWEEN 0 AND 20),
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,run_key),
 FOREIGN KEY(company_id,task_id,task_version) REFERENCES public.smart_task_definitions(company_id,task_id,version) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS smart_task_run_claims_recovery_idx ON public.smart_task_run_claims(company_id,phase,updated_at);
ALTER TABLE public.smart_task_run_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smart_task_run_claims FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS smart_task_run_claims_tenant ON public.smart_task_run_claims;
CREATE POLICY smart_task_run_claims_tenant ON public.smart_task_run_claims FOR ALL TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.smart_task_run_claims FROM PUBLIC,desk_app;
GRANT SELECT ON public.smart_task_run_claims TO desk_app;
GRANT INSERT(company_id,run_key,task_id,task_version) ON public.smart_task_run_claims TO desk_app;
GRANT UPDATE(phase,next_step,revision,updated_at) ON public.smart_task_run_claims TO desk_app;
COMMIT;
