-- Revert application proposal paths before dropping this additive read-only contract.
BEGIN;
DROP FUNCTION IF EXISTS public.business_customer_outreach_hold(uuid,text,uuid);
COMMIT;
