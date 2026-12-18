-- #710: separate AI allowances per business in the one priced ledger.
-- assistant: the Assistant (app and Front Desk plugin); team: Agent Teams; smart_task: free Smart Task setup.
-- Paid pools are capped per UTC calendar month, Smart Task setup per UTC day, by trusted server settings.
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
GRANT INSERT(pool) ON public.workforce_model_budget TO desk_app;
COMMIT;
