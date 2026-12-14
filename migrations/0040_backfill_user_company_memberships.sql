-- ============================================================
-- Migration 0040: company membership backfill and canonical company registry (#471).
--
-- Copies legacy users.company_id values into memberships, then creates/backfills
-- the company registry from those same existing IDs before adding the membership FK.
-- Existing users.company labels are retained where available; otherwise a neutral
-- UUID-derived placeholder is used. No memberships, owners or roles are inferred.
--
-- The registry is company-scoped for the restricted desk_app role via app.company_id.
-- Idempotent. Rollback retains company identity rows and membership rows; it removes
-- only the FK and RLS enforcement added here.
-- ============================================================

BEGIN;

DO $backfill$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'company_id'
  ) AND to_regclass('public.user_company_memberships') IS NOT NULL THEN
    INSERT INTO public.user_company_memberships (user_id, company_id)
    SELECT u.id, u.company_id
    FROM public.users u
    WHERE u.company_id IS NOT NULL
    ON CONFLICT (user_id, company_id) DO NOTHING;
  END IF;
END $backfill$;

CREATE TABLE IF NOT EXISTS public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

DO $shape$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'id' AND data_type = 'uuid'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'name' AND data_type = 'text'
  ) THEN
    RAISE EXCEPTION 'Migration 0040: public.companies exists with an incompatible shape';
  END IF;
END $shape$;

CREATE TEMP TABLE _0040_company_ids (id uuid PRIMARY KEY) ON COMMIT DROP;

DO $collect$
BEGIN
  IF to_regclass('public.user_company_memberships') IS NOT NULL THEN
    EXECUTE 'INSERT INTO pg_temp._0040_company_ids (id)
             SELECT DISTINCT company_id FROM public.user_company_memberships
             WHERE company_id IS NOT NULL ON CONFLICT DO NOTHING';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'company_id'
  ) THEN
    EXECUTE 'INSERT INTO pg_temp._0040_company_ids (id)
             SELECT DISTINCT company_id FROM public.users
             WHERE company_id IS NOT NULL ON CONFLICT DO NOTHING';
  END IF;
END $collect$;

DO $names$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'company'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'company_id'
  ) THEN
    INSERT INTO public.companies (id, name)
    SELECT ids.id,
           COALESCE(MAX(NULLIF(BTRIM(u.company), '')), 'Company ' || LEFT(ids.id::text, 8))
    FROM pg_temp._0040_company_ids ids
    LEFT JOIN public.users u ON u.company_id = ids.id
    GROUP BY ids.id
    ON CONFLICT (id) DO NOTHING;
  ELSE
    INSERT INTO public.companies (id, name)
    SELECT id, 'Company ' || LEFT(id::text, 8)
    FROM pg_temp._0040_company_ids
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $names$;

DO $foreign_key$
BEGIN
  IF to_regclass('public.user_company_memberships') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conrelid = 'public.user_company_memberships'::regclass
         AND conname = 'user_company_memberships_company_registry_fk'
     ) THEN
    ALTER TABLE public.user_company_memberships
      ADD CONSTRAINT user_company_memberships_company_registry_fk
      FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE RESTRICT;
  END IF;
END $foreign_key$;

DO $rls$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'desk_app' AND NOT rolsuper AND NOT rolbypassrls
  ) THEN
    RAISE EXCEPTION 'Migration 0040 requires restricted desk_app role';
  END IF;

  GRANT USAGE ON SCHEMA public TO desk_app;
  ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS companies_tenant_boundary ON public.companies;
  CREATE POLICY companies_tenant_boundary ON public.companies
    FOR SELECT TO desk_app
    USING (id = NULLIF(current_setting('app.company_id', true), '')::uuid);
  GRANT SELECT ON public.companies TO desk_app;
END $rls$;

COMMIT;
