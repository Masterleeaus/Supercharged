-- Fail closed if durable deduplication/audit evidence exists.
BEGIN;
SET LOCAL row_security=off;
DO $guard$ BEGIN
 IF EXISTS (SELECT 1 FROM public.smart_task_effect_receipts) THEN
  RAISE EXCEPTION 'Cannot remove nonempty Smart Task effect receipts' USING ERRCODE='55000';
 END IF;
END $guard$;
DROP TABLE public.smart_task_effect_receipts;
COMMIT;
