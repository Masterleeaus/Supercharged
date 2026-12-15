-- Guarded reversal: refuse to delete any durable run identity or receipt checkpoint.
BEGIN;
-- Do not let forced RLS hide existing receipts from the rollback guard.
SET LOCAL row_security = off;
LOCK TABLE public.smart_task_run_claims IN ACCESS EXCLUSIVE MODE;
DO $guard$ BEGIN
 IF EXISTS (SELECT 1 FROM public.smart_task_run_claims) THEN
  RAISE EXCEPTION 'Cannot remove nonempty Smart Task checkpoints' USING ERRCODE='55000';
 END IF;
END $guard$;
DROP TABLE public.smart_task_run_claims;
COMMIT;
