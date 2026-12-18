-- Rolling back removes saved company controls; the routes then serve catalogue defaults again.
BEGIN;
DROP TABLE IF EXISTS public.workforce_company_controls;
COMMIT;
