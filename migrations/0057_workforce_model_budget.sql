-- #710: canonical durable priced model budget ledger.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'workforce_model_budget requires restricted desk_app';
 END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.workforce_model_budget (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 run_id text NOT NULL CHECK (run_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
 call_id uuid NOT NULL,
 attempt integer NOT NULL CHECK (attempt IN (1,2)),
 model text NOT NULL CHECK (model ~ '^[A-Za-z0-9._:-]{1,128}$'),
 -- Explicit UTC date selected under the company's reservation lock.
 budget_day date NOT NULL,
 max_input_tokens integer NOT NULL CHECK (max_input_tokens BETWEEN 1 AND 12256),
 max_output_tokens integer NOT NULL CHECK (max_output_tokens BETWEEN 1 AND 2048),
 input_price_micros bigint NOT NULL CHECK (input_price_micros > 0),
 output_price_micros bigint NOT NULL CHECK (output_price_micros > 0),
 accounted_tokens numeric(30,0) NOT NULL CHECK (accounted_tokens >= 0),
 accounted_micros numeric(40,0) NOT NULL CHECK (accounted_micros >= 0),
 actual_input_tokens bigint CHECK (actual_input_tokens >= 0),
 actual_output_tokens bigint CHECK (actual_output_tokens >= 0),
 outcome text CHECK (outcome IN ('success','rate_limited','unavailable','invalid_response','usage_exceeded','incomplete')),
 created_at timestamptz NOT NULL DEFAULT now(),
 settled_at timestamptz,
 PRIMARY KEY(company_id,run_id,call_id,attempt),
 CHECK ((actual_input_tokens IS NULL) = (actual_output_tokens IS NULL)),
 CHECK ((outcome IS NULL) = (settled_at IS NULL)),
 CHECK (outcome IS NOT NULL OR actual_input_tokens IS NULL),
 CHECK (outcome IS DISTINCT FROM 'success' OR actual_input_tokens IS NOT NULL),
 CHECK (accounted_tokens = COALESCE(actual_input_tokens::numeric+actual_output_tokens::numeric,max_input_tokens+max_output_tokens)),
 CHECK (accounted_micros = ceil((COALESCE(actual_input_tokens,max_input_tokens)::numeric*input_price_micros+COALESCE(actual_output_tokens,max_output_tokens)::numeric*output_price_micros)/1000000))
);
CREATE INDEX IF NOT EXISTS workforce_model_budget_day_idx ON public.workforce_model_budget(company_id,budget_day);
ALTER TABLE public.workforce_model_budget ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workforce_model_budget FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workforce_model_budget_tenant ON public.workforce_model_budget;
CREATE POLICY workforce_model_budget_tenant ON public.workforce_model_budget FOR ALL TO desk_app
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.workforce_model_budget FROM PUBLIC,desk_app;
GRANT SELECT ON public.workforce_model_budget TO desk_app;
GRANT INSERT(company_id,run_id,call_id,attempt,model,max_input_tokens,max_output_tokens,input_price_micros,output_price_micros,accounted_tokens,accounted_micros,budget_day) ON public.workforce_model_budget TO desk_app;
GRANT UPDATE(outcome,actual_input_tokens,actual_output_tokens,accounted_tokens,accounted_micros,settled_at) ON public.workforce_model_budget TO desk_app;
COMMIT;
