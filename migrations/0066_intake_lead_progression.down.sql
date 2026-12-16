-- Refuse a destructive rollback once evidence or noninitial state exists.
BEGIN;
DO $guard$ BEGIN
 IF EXISTS (SELECT 1 FROM public.intake_lead_transition_receipts) OR EXISTS (SELECT 1 FROM public.intake_leads WHERE lifecycle_revision<>0 OR lifecycle_state<>'discovered') THEN
  RAISE EXCEPTION 'Lead progression contains operational evidence; revert application only and preserve records';
 END IF;
END $guard$;
DROP TABLE public.intake_lead_transition_receipts;
ALTER TABLE public.intake_leads DROP CONSTRAINT intake_leads_lifecycle_chk, DROP COLUMN lifecycle_revision, DROP COLUMN lifecycle_state;
COMMIT;
