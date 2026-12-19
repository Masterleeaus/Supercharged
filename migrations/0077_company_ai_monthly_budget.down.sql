BEGIN;
-- Never erase configured budget protections as an unattended rollback.
DO $guard$ BEGIN
 IF to_regclass('public.company_ai_monthly_budgets') IS NOT NULL THEN
  LOCK TABLE public.company_ai_monthly_budgets IN ACCESS EXCLUSIVE MODE;
  IF EXISTS(SELECT 1 FROM public.company_ai_monthly_budgets) THEN
   RAISE EXCEPTION 'Configured AI budgets require reviewed roll-forward' USING ERRCODE='55000';
  END IF;
 END IF;
END $guard$;
DROP FUNCTION IF EXISTS public.company_ai_commercial_grants(uuid);
DROP FUNCTION IF EXISTS public.set_company_ai_monthly_budget(uuid,text,bigint,bigint,integer);
DROP TABLE IF EXISTS public.company_ai_monthly_budgets;
COMMIT;
