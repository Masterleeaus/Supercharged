-- #489: one saved controls document per company (roles, tiers, action limits, budgets, approval rules).
-- Read and written only inside the tenant transaction (desk_app, app.company_id). Writes are compare-and-set on version.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'workforce_company_controls requires restricted desk_app';
 END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.workforce_company_controls (
 company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
 version integer NOT NULL CHECK (version >= 1),
 controls jsonb NOT NULL CHECK (jsonb_typeof(controls) = 'object'),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.workforce_company_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workforce_company_controls FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workforce_company_controls_tenant ON public.workforce_company_controls;
CREATE POLICY workforce_company_controls_tenant ON public.workforce_company_controls FOR ALL TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.workforce_company_controls FROM PUBLIC,desk_app;
GRANT SELECT ON public.workforce_company_controls TO desk_app;
GRANT INSERT(company_id,version,controls,updated_at) ON public.workforce_company_controls TO desk_app;
GRANT UPDATE(version,controls,updated_at) ON public.workforce_company_controls TO desk_app;
COMMIT;
