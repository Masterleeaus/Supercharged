-- Preserve which allowance paid for each receipt: refuse to drop pools that are in use.
BEGIN;
SET LOCAL row_security = off;
DO $guard$ BEGIN
 IF to_regclass('public.workforce_model_budget') IS NOT NULL AND EXISTS (
   SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='workforce_model_budget' AND column_name='pool') THEN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='workforce_model_budget' AND column_name='funding_mode') THEN
   IF EXISTS (SELECT 1 FROM public.workforce_model_budget WHERE funding_mode <> 'legacy') THEN
    RAISE EXCEPTION 'Cannot remove funding classification while commercial receipts exist' USING ERRCODE='55000';
   END IF;
  END IF;
  -- Smart Task setup rows are still recognisable by run id; Agent Teams rows would read as Assistant spend.
  IF EXISTS (SELECT 1 FROM public.workforce_model_budget WHERE pool = 'team') THEN
   RAISE EXCEPTION 'Cannot remove model budget pools while Agent Teams receipts exist' USING ERRCODE='55000';
  END IF;
 END IF;
END $guard$;
DROP INDEX IF EXISTS public.workforce_model_budget_funding_day_idx;
ALTER TABLE IF EXISTS public.workforce_model_budget DROP CONSTRAINT IF EXISTS workforce_model_budget_funding_check;
ALTER TABLE IF EXISTS public.workforce_model_budget DROP COLUMN IF EXISTS price_revision, DROP COLUMN IF EXISTS price_currency, DROP COLUMN IF EXISTS funding_mode;
DROP INDEX IF EXISTS public.workforce_model_budget_pool_day_idx;
ALTER TABLE IF EXISTS public.workforce_model_budget DROP CONSTRAINT IF EXISTS workforce_model_budget_pool_check;
ALTER TABLE IF EXISTS public.workforce_model_budget DROP COLUMN IF EXISTS pool;
COMMIT;
