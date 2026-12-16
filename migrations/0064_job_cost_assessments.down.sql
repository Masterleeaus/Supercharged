-- Roll back the application first. Do not destroy recorded cost evidence.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.job_cost_assessments') IS NOT NULL AND
    EXISTS (SELECT 1 FROM public.job_cost_assessments) THEN
  RAISE EXCEPTION 'Preserve populated job cost assessments; roll forward or export under owner approval';
 END IF;
END $guard$;
DROP TABLE IF EXISTS public.job_cost_assessments;
COMMIT;
