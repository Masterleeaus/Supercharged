-- Preserve financial receipts and unresolved reservations.
BEGIN;
-- A restricted owner must not mistake hidden ledger rows for an empty table.
SET LOCAL row_security = off;
DO $guard$ BEGIN
 IF to_regclass('public.workforce_model_budget') IS NOT NULL THEN
  IF EXISTS (SELECT 1 FROM public.workforce_model_budget) THEN
  RAISE EXCEPTION 'Cannot remove nonempty model budget ledger' USING ERRCODE='55000';
  END IF;
 END IF;
END $guard$;
DROP TABLE IF EXISTS public.workforce_model_budget;
COMMIT;
