-- Operator-reviewed rollback only: restore the known 0031/0055 grants.
-- This deliberately reopens the previous tenant credential access; do not
-- use as a normal retry. Unknown historical/PUBLIC/column grants are not restored.
BEGIN;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.otp_verifications,public.refresh_tokens TO desk_app;
COMMIT;
