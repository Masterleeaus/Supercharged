-- Preserve financial receipts and unresolved reservations.
BEGIN;
DO $guard$ BEGIN
 IF EXISTS (SELECT 1 FROM public.workforce_model_budget) THEN
  RAISE EXCEPTION 'Cannot remove nonempty model budget ledger' USING ERRCODE='55000';
 END IF;
END $guard$;
DROP TABLE public.workforce_model_budget;
COMMIT;
