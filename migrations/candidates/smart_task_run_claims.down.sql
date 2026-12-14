-- Candidate reversal: refuse to delete any durable run identity or receipt checkpoint.
BEGIN;
DO $guard$ BEGIN
 IF EXISTS (SELECT 1 FROM public.smart_task_run_claims) THEN
  RAISE EXCEPTION 'Cannot remove nonempty Smart Task checkpoints' USING ERRCODE='55000';
 END IF;
END $guard$;
DROP TABLE public.smart_task_run_claims;
COMMIT;
