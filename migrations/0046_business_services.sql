-- #629/#630: one canonical company-owned service catalogue.
-- 0045 is reserved for booking integration. Reconcile final registry order before merge.
-- Prices are pre-tax minor units. No assumed tax policy or currency default.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'business_services requires restricted desk_app';
 END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.business_services (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 name text NOT NULL,
 description text,
 pricing_mode text NOT NULL,
 rate_cents integer NOT NULL,
 currency text NOT NULL,
 duration_minutes integer NOT NULL,
 active boolean NOT NULL DEFAULT true,
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT business_services_name_chk CHECK (length(btrim(name)) BETWEEN 1 AND 200),
 CONSTRAINT business_services_description_chk CHECK (length(description) <= 5000),
 CONSTRAINT business_services_mode_chk CHECK (pricing_mode IN ('fixed','hourly')),
 CONSTRAINT business_services_rate_chk CHECK (rate_cents BETWEEN 0 AND 100000000),
 CONSTRAINT business_services_currency_chk CHECK (currency ~ '^[A-Z]{3}$'),
 CONSTRAINT business_services_duration_chk CHECK (duration_minutes BETWEEN 5 AND 480),
 CONSTRAINT business_services_version_chk CHECK (version > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS business_services_company_id_uidx ON public.business_services(company_id,id);
ALTER TABLE public.business_services ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS business_services_tenant_boundary ON public.business_services;
CREATE POLICY business_services_tenant_boundary ON public.business_services FOR ALL TO desk_app
 USING (company_id = nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK (company_id = nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.business_services FROM PUBLIC;
REVOKE DELETE, TRUNCATE ON public.business_services FROM desk_app;
GRANT SELECT, INSERT, UPDATE ON public.business_services TO desk_app;
COMMIT;
