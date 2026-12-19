-- #710/#1089: workload attribution and funding classification in the one priced ledger.
-- Legacy receipts retain their original values; currency is not inferred.
-- Commercial managed reservations share a single AUD monthly ceiling; BYOK receipts are separate.
BEGIN;
-- A restricted owner must fail loudly here, never silently skip rows that row security hides.
SET LOCAL row_security = off;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'workforce_model_budget pool requires restricted desk_app';
 END IF;
END $guard$;
ALTER TABLE public.workforce_model_budget ADD COLUMN IF NOT EXISTS pool text;
-- Rows written before this migration were Assistant drafts or Smart Task setup calls.
UPDATE public.workforce_model_budget
   SET pool = CASE WHEN run_id LIKE 'smart-task-setup:%' THEN 'smart_task' ELSE 'assistant' END
 WHERE pool IS NULL;
ALTER TABLE public.workforce_model_budget ALTER COLUMN pool SET NOT NULL;
ALTER TABLE public.workforce_model_budget DROP CONSTRAINT IF EXISTS workforce_model_budget_pool_check;
ALTER TABLE public.workforce_model_budget ADD CONSTRAINT workforce_model_budget_pool_check CHECK (pool IN ('assistant','team','smart_task'));
CREATE INDEX IF NOT EXISTS workforce_model_budget_pool_day_idx ON public.workforce_model_budget(company_id,pool,budget_day);
ALTER TABLE public.workforce_model_budget ADD COLUMN IF NOT EXISTS funding_mode text NOT NULL DEFAULT 'legacy';
ALTER TABLE public.workforce_model_budget ADD COLUMN IF NOT EXISTS price_currency text;
ALTER TABLE public.workforce_model_budget ADD COLUMN IF NOT EXISTS price_revision text;
ALTER TABLE public.workforce_model_budget DROP CONSTRAINT IF EXISTS workforce_model_budget_funding_check;
ALTER TABLE public.workforce_model_budget ADD CONSTRAINT workforce_model_budget_funding_check CHECK (
 (funding_mode='legacy' AND price_currency IS NULL AND price_revision IS NULL) OR
 (funding_mode IN ('managed','byok') AND price_currency IS NOT NULL AND price_currency ~ '^[A-Z]{3}$'
  AND price_revision IS NOT NULL AND price_revision ~ '^[A-Za-z0-9._:-]{1,128}$'
  AND (funding_mode<>'managed' OR price_currency='AUD')));
CREATE INDEX IF NOT EXISTS workforce_model_budget_funding_day_idx ON public.workforce_model_budget(company_id,funding_mode,budget_day);
GRANT INSERT(pool,funding_mode,price_currency,price_revision) ON public.workforce_model_budget TO desk_app;
COMMIT;
