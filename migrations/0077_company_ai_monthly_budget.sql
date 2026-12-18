-- #1089/#710: explicit owner-controlled monthly business AI budget.
-- This is a settings table, not a second usage ledger. No default amount.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls)
 OR to_regprocedure('public.business_actor_role(uuid,text)') IS NULL
 OR to_regclass('public.audit_logs') IS NULL
 THEN RAISE EXCEPTION 'AI budget requires existing restricted authority and audit boundary'; END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.company_ai_monthly_budgets (
 company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE RESTRICT,
 monthly_tokens bigint CHECK(monthly_tokens BETWEEN 1 AND 9007199254740991),
 monthly_aud_micros bigint CHECK(monthly_aud_micros BETWEEN 1 AND 9007199254740991),
 revision integer NOT NULL CHECK(revision > 0),
 updated_by varchar(255) NOT NULL CHECK(length(updated_by) BETWEEN 1 AND 255),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(monthly_tokens IS NOT NULL OR monthly_aud_micros IS NOT NULL)
);
ALTER TABLE public.company_ai_monthly_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_ai_monthly_budgets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS company_ai_monthly_budgets_tenant ON public.company_ai_monthly_budgets;
CREATE POLICY company_ai_monthly_budgets_tenant ON public.company_ai_monthly_budgets FOR ALL
 USING(company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK(company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.company_ai_monthly_budgets FROM PUBLIC,desk_app;
GRANT SELECT ON public.company_ai_monthly_budgets TO desk_app;

-- The authenticated server supplies actor identity. Never expose raw SQL to clients.
-- Same lock key as workforce_model_budget; updates and reservations serialize.
CREATE OR REPLACE FUNCTION public.set_company_ai_monthly_budget(p_company uuid,p_actor text,p_tokens bigint,p_aud_micros bigint,p_expected_revision integer)
RETURNS TABLE(monthly_tokens bigint,monthly_aud_micros bigint,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE before_tokens bigint; before_micros bigint; before_revision integer; new_revision integer;
BEGIN
 IF p_company IS NULL OR p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid
 OR current_setting('transaction_isolation') <> 'read committed'
 THEN RAISE EXCEPTION 'AI budget scope denied' USING ERRCODE='42501'; END IF;
 IF p_actor IS NULL OR length(p_actor) NOT BETWEEN 1 AND 255
 OR (p_tokens IS NULL AND p_aud_micros IS NULL)
 OR (p_tokens IS NOT NULL AND p_tokens NOT BETWEEN 1 AND 9007199254740991)
 OR (p_aud_micros IS NOT NULL AND p_aud_micros NOT BETWEEN 1 AND 9007199254740991)
 OR (p_expected_revision IS NOT NULL AND p_expected_revision < 1)
 THEN RAISE EXCEPTION 'Invalid AI budget' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company::text,710));
 IF public.business_actor_role(p_company,p_actor) IS DISTINCT FROM 'owner'
 THEN RAISE EXCEPTION 'AI budget owner required' USING ERRCODE='42501'; END IF;
 SELECT b.monthly_tokens,b.monthly_aud_micros,b.revision INTO before_tokens,before_micros,before_revision
 FROM public.company_ai_monthly_budgets b WHERE b.company_id=p_company FOR UPDATE;
 IF before_revision IS DISTINCT FROM p_expected_revision
 THEN RAISE EXCEPTION 'AI budget changed' USING ERRCODE='40001'; END IF;
 new_revision:=COALESCE(before_revision,0)+1;
 INSERT INTO public.company_ai_monthly_budgets AS b(company_id,monthly_tokens,monthly_aud_micros,revision,updated_by)
 VALUES(p_company,p_tokens,p_aud_micros,new_revision,p_actor)
 ON CONFLICT(company_id) DO UPDATE SET monthly_tokens=EXCLUDED.monthly_tokens,
 monthly_aud_micros=EXCLUDED.monthly_aud_micros,revision=EXCLUDED.revision,updated_by=EXCLUDED.updated_by,updated_at=clock_timestamp();
 INSERT INTO public.audit_logs(company_id,user_id,action,resource_type,resource_id,metadata,severity)
 VALUES(p_company,p_actor,'ai.monthly_budget.set','company_ai_monthly_budget',p_company::text,
 jsonb_build_object('fromTokens',before_tokens,'fromAudMicros',before_micros,'toTokens',p_tokens,'toAudMicros',p_aud_micros,'revision',new_revision),'info');
 RETURN QUERY SELECT p_tokens,p_aud_micros,new_revision;
END $fn$;
REVOKE ALL ON FUNCTION public.set_company_ai_monthly_budget(uuid,text,bigint,bigint,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_company_ai_monthly_budget(uuid,text,bigint,bigint,integer) TO desk_app;

-- Internal commercial admission read. Do not grant desk_app access to account or subscription tables.
-- Expose only the company-bound active grant and the approved catalogue metadata, never billing secrets.
CREATE OR REPLACE FUNCTION public.company_ai_commercial_grants(p_company uuid)
RETURNS TABLE(subscription_id text,plan_id text,company_id text,features jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $grant$
BEGIN
 IF p_company IS NULL OR p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid
 OR current_setting('transaction_isolation') <> 'read committed'
 THEN RAISE EXCEPTION 'AI commercial scope denied' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company::text,710));
 RETURN QUERY SELECT DISTINCT s.id::text,p.id::text,s.company_id::text,
  jsonb_build_object('titan_zero_commercial',p.features->'titan_zero_commercial')
 FROM public.user_company_memberships m
 JOIN public.users u ON u.id=m.user_id AND u.is_active=true AND u.is_deleted=false
 JOIN public.user_subscriptions s ON s.user_id=m.user_id AND s.company_id=m.company_id
 JOIN public.plans p ON p.id=s.plan_id
 WHERE m.company_id=p_company AND m.role='owner'
 AND s.status='active' AND s.current_period_start <= (clock_timestamp() AT TIME ZONE 'UTC')
 AND s.current_period_end > (clock_timestamp() AT TIME ZONE 'UTC')
 AND p.is_active=true AND lower(p.name)<>'free'
 AND (p.monthly_price>0 OR COALESCE(p.yearly_price,0)>0)
 LIMIT 2;
END $grant$;
REVOKE ALL ON FUNCTION public.company_ai_commercial_grants(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.company_ai_commercial_grants(uuid) TO desk_app;
COMMIT;
