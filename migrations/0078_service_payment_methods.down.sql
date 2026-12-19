-- No production payment instructions or audit evidence may be discarded by rollback.
BEGIN;
SET LOCAL row_security=off;
LOCK TABLE public.service_invoice_payment_instructions,public.service_payment_method_current,public.service_payment_method_versions IN ACCESS EXCLUSIVE MODE;
DO $floor$ BEGIN
 IF EXISTS(SELECT 1 FROM public.service_invoice_payment_instructions)
 OR EXISTS(SELECT 1 FROM public.service_payment_method_current)
 OR EXISTS(SELECT 1 FROM public.service_payment_method_versions) THEN
  RAISE EXCEPTION '0078 down refused, nothing was dropped: payment instructions or versions exist' USING ERRCODE='55000';
 END IF;
END $floor$;
DROP FUNCTION IF EXISTS public.business_store_service_payment_method(uuid,text,text,boolean,text,text,text,text,text,text,boolean);
DROP TRIGGER IF EXISTS service_invoice_payment_instructions_capture ON public.service_invoices;
DROP FUNCTION IF EXISTS public.capture_service_invoice_payment_instructions();
DROP TRIGGER IF EXISTS service_invoice_payment_instructions_no_truncate ON public.service_invoice_payment_instructions;
DROP TRIGGER IF EXISTS service_invoice_payment_instructions_immutable ON public.service_invoice_payment_instructions;
DROP TRIGGER IF EXISTS service_payment_method_version_no_truncate ON public.service_payment_method_versions;
DROP TRIGGER IF EXISTS service_payment_method_version_immutable ON public.service_payment_method_versions;
DROP FUNCTION IF EXISTS public.reject_service_payment_instruction_mutation();
DROP TABLE IF EXISTS public.service_invoice_payment_instructions;
DROP TABLE IF EXISTS public.service_payment_method_current;
DROP TABLE IF EXISTS public.service_payment_method_versions;
COMMIT;
