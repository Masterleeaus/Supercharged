-- Preserve financial history and append-only/immutability constraints on rollback.
-- Withdraw tenant application access; reapply the up migration to restore.
BEGIN;
REVOKE SELECT,INSERT,UPDATE ON public.service_invoice_payments,public.service_invoices FROM desk_app;
DROP POLICY IF EXISTS service_invoices_tenant_boundary ON public.service_invoices;
DROP POLICY IF EXISTS service_invoice_payments_tenant_boundary ON public.service_invoice_payments;
COMMIT;
