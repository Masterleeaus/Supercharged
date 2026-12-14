-- ============================================================
-- Migration 0044: canonical MVP customer and property tables (#629).
--
-- Drizzle already declares clients and properties, but no active numbered
-- migration creates them or applies tenant RLS. This migration makes the
-- declared minimum customer/property schema real on fresh and upgraded DBs.
--
-- Existing company IDs in either table are reconciled into companies before
-- foreign keys are added. Existing rows with missing tenant/parent identity
-- fail the migration; they are never guessed, reassigned or discarded.
--
-- RLS is enforced for desk_app using transaction-local app.company_id.
-- The migration runner's own role retains the existing 0031 compatibility
-- policy until all business routes move to the approved restricted tenant path.
--
-- Idempotent. Rollback retains customer/property data and integrity constraints;
-- it removes only this migration's RLS policies and grants.
-- ============================================================

BEGIN;

DO $company_guard$
BEGIN
  IF to_regclass('public.companies') IS NULL THEN
    RAISE EXCEPTION 'Migration 0044 requires the canonical companies table (0041a_company_registry)';
  END IF;
END $company_guard$;

CREATE TABLE IF NOT EXISTS public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  name text NOT NULL,
  email text,
  phone text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  client_id uuid NOT NULL,
  name text,
  address text NOT NULL,
  city text,
  state text,
  zip text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $shape$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='clients' AND column_name='id'
      AND data_type='uuid' AND is_nullable='NO'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='clients' AND column_name='company_id'
      AND data_type='uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='clients' AND column_name='name'
      AND data_type='text'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='clients' AND column_name='created_at'
      AND data_type='timestamp with time zone'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='clients' AND column_name='updated_at'
      AND data_type='timestamp with time zone'
  ) THEN
    RAISE EXCEPTION 'Migration 0044: public.clients exists with an incompatible shape';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='properties' AND column_name='id'
      AND data_type='uuid' AND is_nullable='NO'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='properties' AND column_name='company_id'
      AND data_type='uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='properties' AND column_name='client_id'
      AND data_type='uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='properties' AND column_name='address'
      AND data_type='text'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='properties' AND column_name='created_at'
      AND data_type='timestamp with time zone'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='properties' AND column_name='updated_at'
      AND data_type='timestamp with time zone'
  ) THEN
    RAISE EXCEPTION 'Migration 0044: public.properties exists with an incompatible shape';
  END IF;
END $shape$;

DO $existing_rows$
BEGIN
  IF EXISTS (SELECT 1 FROM public.clients WHERE company_id IS NULL) THEN
    RAISE EXCEPTION 'Migration 0044: clients contains NULL company_id; reconcile ownership before retrying';
  END IF;
  IF EXISTS (SELECT 1 FROM public.properties WHERE company_id IS NULL OR client_id IS NULL) THEN
    RAISE EXCEPTION 'Migration 0044: properties contains NULL company_id/client_id; reconcile ownership before retrying';
  END IF;
END $existing_rows$;

ALTER TABLE public.clients ALTER COLUMN company_id SET NOT NULL;
ALTER TABLE public.clients ALTER COLUMN name SET NOT NULL;
ALTER TABLE public.properties ALTER COLUMN company_id SET NOT NULL;
ALTER TABLE public.properties ALTER COLUMN client_id SET NOT NULL;
ALTER TABLE public.properties ALTER COLUMN address SET NOT NULL;

CREATE TEMP TABLE _0044_company_ids (id uuid PRIMARY KEY) ON COMMIT DROP;

INSERT INTO pg_temp._0044_company_ids (id)
SELECT company_id FROM public.clients
UNION
SELECT company_id FROM public.properties
ON CONFLICT DO NOTHING;

DO $company_names$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='users' AND column_name='company'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='users' AND column_name='company_id'
  ) THEN
    INSERT INTO public.companies (id, name)
    SELECT ids.id,
           COALESCE(MAX(NULLIF(BTRIM(u.company), '')), 'Company ' || LEFT(ids.id::text, 8))
    FROM pg_temp._0044_company_ids ids
    LEFT JOIN public.users u ON u.company_id = ids.id
    GROUP BY ids.id
    ON CONFLICT (id) DO NOTHING;
  ELSE
    INSERT INTO public.companies (id, name)
    SELECT id, 'Company ' || LEFT(id::text, 8)
    FROM pg_temp._0044_company_ids
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $company_names$;

CREATE INDEX IF NOT EXISTS clients_company_id_idx ON public.clients (company_id);
CREATE UNIQUE INDEX IF NOT EXISTS clients_company_id_uidx ON public.clients (company_id, id);
CREATE INDEX IF NOT EXISTS properties_company_id_idx ON public.properties (company_id);
CREATE UNIQUE INDEX IF NOT EXISTS properties_company_id_uidx ON public.properties (company_id, id);

DO $foreign_keys$
DECLARE
  existing_fk name;
BEGIN
  -- A legacy single-column FK does not establish tenant-safe parent ownership.
  -- Match the exact ordered columns and validate even pre-existing NOT VALID constraints.
  SELECT conname INTO existing_fk FROM pg_constraint
    WHERE conrelid='public.clients'::regclass
      AND confrelid='public.companies'::regclass AND contype='f'
      AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.clients'::regclass AND attname='company_id' AND NOT attisdropped)]
      AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.companies'::regclass AND attname='id' AND NOT attisdropped)]
    ORDER BY convalidated DESC, conname LIMIT 1;
  IF existing_fk IS NULL THEN
    ALTER TABLE public.clients
      ADD CONSTRAINT clients_company_registry_fk
      FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  ELSE
    EXECUTE format('ALTER TABLE public.clients VALIDATE CONSTRAINT %I', existing_fk);
  END IF;

  SELECT conname INTO existing_fk FROM pg_constraint
    WHERE conrelid='public.properties'::regclass
      AND confrelid='public.companies'::regclass AND contype='f'
      AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.properties'::regclass AND attname='company_id' AND NOT attisdropped)]
      AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.companies'::regclass AND attname='id' AND NOT attisdropped)]
    ORDER BY convalidated DESC, conname LIMIT 1;
  IF existing_fk IS NULL THEN
    ALTER TABLE public.properties
      ADD CONSTRAINT properties_company_registry_fk
      FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;
  ELSE
    EXECUTE format('ALTER TABLE public.properties VALIDATE CONSTRAINT %I', existing_fk);
  END IF;

  SELECT conname INTO existing_fk FROM pg_constraint
    WHERE conrelid='public.properties'::regclass
      AND confrelid='public.clients'::regclass AND contype='f'
      AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.properties'::regclass AND attname='company_id' AND NOT attisdropped),
          (SELECT attnum FROM pg_attribute WHERE attrelid='public.properties'::regclass AND attname='client_id' AND NOT attisdropped)]
      AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.clients'::regclass AND attname='company_id' AND NOT attisdropped),
          (SELECT attnum FROM pg_attribute WHERE attrelid='public.clients'::regclass AND attname='id' AND NOT attisdropped)]
    ORDER BY convalidated DESC, conname LIMIT 1;
  IF existing_fk IS NULL THEN
    ALTER TABLE public.properties
      ADD CONSTRAINT properties_client_fk
      FOREIGN KEY (company_id, client_id) REFERENCES public.clients(company_id, id) ON DELETE CASCADE;
  ELSE
    EXECUTE format('ALTER TABLE public.properties VALIDATE CONSTRAINT %I', existing_fk);
  END IF;
END $foreign_keys$;

DO $rls$
DECLARE
  migration_role text := current_user;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls
  ) THEN
    RAISE EXCEPTION 'Migration 0044 requires restricted desk_app role';
  END IF;

  GRANT USAGE ON SCHEMA public TO desk_app;

  ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS clients_tenant_boundary ON public.clients;
  CREATE POLICY clients_tenant_boundary ON public.clients
    FOR ALL TO desk_app
    USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid)
    WITH CHECK (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.clients TO desk_app;

  ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS properties_tenant_boundary ON public.properties;
  CREATE POLICY properties_tenant_boundary ON public.properties
    FOR ALL TO desk_app
    USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid)
    WITH CHECK (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.properties TO desk_app;

  IF migration_role <> 'desk_app' THEN
    DROP POLICY IF EXISTS clients_app_role_access ON public.clients;
    EXECUTE format(
      'CREATE POLICY clients_app_role_access ON public.clients FOR ALL TO %I USING (true) WITH CHECK (true)',
      migration_role
    );
    DROP POLICY IF EXISTS properties_app_role_access ON public.properties;
    EXECUTE format(
      'CREATE POLICY properties_app_role_access ON public.properties FOR ALL TO %I USING (true) WITH CHECK (true)',
      migration_role
    );
  END IF;
END $rls$;

COMMIT;
