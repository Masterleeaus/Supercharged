-- #629: service-business invoicing; never reuse platform subscription invoices.
BEGIN;
DO $role$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Service invoicing requires restricted desk_app';
 END IF;
END $role$;
CREATE TABLE IF NOT EXISTS public.service_invoices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 quote_id uuid NOT NULL, work_order_id uuid NOT NULL, client_id uuid NOT NULL,
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 subtotal_cents integer NOT NULL CHECK(subtotal_cents>=0),
 tax_cents integer NOT NULL CHECK(tax_cents>=0),
 total_cents integer NOT NULL CHECK(total_cents>=0 AND total_cents::bigint=subtotal_cents::bigint+tax_cents::bigint),
 paid_cents integer NOT NULL DEFAULT 0 CHECK(paid_cents>=0 AND paid_cents<=total_cents),
 status text NOT NULL DEFAULT 'draft',
 due_at timestamptz, issued_at timestamptz, paid_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,id), UNIQUE(company_id,quote_id), UNIQUE(company_id,work_order_id),
 FOREIGN KEY(company_id,quote_id) REFERENCES public.estimates(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,client_id,work_order_id) REFERENCES public.work_orders(company_id,client_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,client_id) REFERENCES public.clients(company_id,id) ON DELETE RESTRICT,
 CHECK((status IN ('draft','void') AND paid_cents=0) OR
       (status='sent' AND paid_cents=0 AND total_cents>0) OR
       (status='partial' AND paid_cents>0 AND paid_cents<total_cents) OR
       (status='overdue' AND paid_cents<total_cents) OR
       (status='paid' AND paid_cents=total_cents)),
 CHECK(status IN ('draft','void') OR issued_at IS NOT NULL),
 CHECK((status='paid')=(paid_at IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS public.service_invoice_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL, invoice_id uuid NOT NULL,
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 method text NOT NULL CHECK(method IN ('cash','payid','bank_transfer','card','other')),
 idempotency_key text NOT NULL CHECK(idempotency_key ~ '^[A-Za-z0-9_-]{1,128}$'),
 recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,invoice_id,idempotency_key),
 FOREIGN KEY(company_id,invoice_id) REFERENCES public.service_invoices(company_id,id) ON DELETE RESTRICT
);
CREATE OR REPLACE FUNCTION public.guard_service_invoice() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'draft' OR NEW.paid_cents<>0 OR NEW.issued_at IS NOT NULL THEN
   RAISE EXCEPTION 'Invoice must start in draft' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
   SELECT 1 FROM public.estimates q JOIN public.work_orders j
    ON j.company_id=q.company_id AND j.id=q.work_order_id
   WHERE q.company_id=NEW.company_id AND q.id=NEW.quote_id AND q.status='approved'
    AND j.id=NEW.work_order_id AND j.status='completed' AND j.client_id=NEW.client_id
    AND q.client_id=NEW.client_id AND q.currency=NEW.currency AND j.currency=NEW.currency
    AND q.total_cents=j.total_cents AND q.subtotal_cents=NEW.subtotal_cents
    AND q.tax_cents=NEW.tax_cents AND q.total_cents=NEW.total_cents
  ) THEN RAISE EXCEPTION 'Invoice requires completed approved quote/job' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 -- Final invoice is the quote snapshot; do not reprice or reassign it.
 IF (NEW.id,NEW.company_id,NEW.quote_id,NEW.work_order_id,NEW.client_id,NEW.currency,NEW.subtotal_cents,NEW.tax_cents,NEW.total_cents,NEW.created_at)
 IS DISTINCT FROM (OLD.id,OLD.company_id,OLD.quote_id,OLD.work_order_id,OLD.client_id,OLD.currency,OLD.subtotal_cents,OLD.tax_cents,OLD.total_cents,OLD.created_at)
 OR (OLD.status<>'draft' AND (NEW.due_at,NEW.issued_at) IS DISTINCT FROM (OLD.due_at,OLD.issued_at))
 OR (OLD.paid_at IS NOT NULL AND NEW.paid_at IS DISTINCT FROM OLD.paid_at)
 OR NEW.paid_cents<OLD.paid_cents THEN
  RAISE EXCEPTION 'Invoice snapshot is immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.status<>OLD.status AND NOT (
  (OLD.status='draft' AND NEW.status IN ('sent','paid','void')) OR
  (OLD.status IN ('sent','partial','overdue') AND NEW.status IN ('partial','paid','overdue','void'))
 ) THEN RAISE EXCEPTION 'Invalid invoice transition' USING ERRCODE='23514'; END IF;
 IF NEW.paid_cents<>COALESCE((SELECT sum(p.amount_cents) FROM public.service_invoice_payments p WHERE p.company_id=NEW.company_id AND p.invoice_id=NEW.id),0) THEN
  RAISE EXCEPTION 'Invoice balance must match receipt ledger' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS service_invoice_guard ON public.service_invoices;
CREATE TRIGGER service_invoice_guard BEFORE INSERT OR UPDATE ON public.service_invoices FOR EACH ROW EXECUTE FUNCTION public.guard_service_invoice();
CREATE OR REPLACE FUNCTION public.apply_service_invoice_payment() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE i public.service_invoices%ROWTYPE; next_paid bigint;
BEGIN
 SELECT * INTO i FROM public.service_invoices WHERE company_id=NEW.company_id AND id=NEW.invoice_id FOR UPDATE;
 IF NOT FOUND OR i.status NOT IN ('sent','partial','overdue') OR i.currency<>NEW.currency THEN
  RAISE EXCEPTION 'Invoice is not payable' USING ERRCODE='23514';
 END IF;
 next_paid=i.paid_cents::bigint+NEW.amount_cents;
 IF next_paid>i.total_cents THEN RAISE EXCEPTION 'Payment exceeds balance' USING ERRCODE='23514'; END IF;
 UPDATE public.service_invoices SET paid_cents=next_paid::integer,
  status=CASE WHEN next_paid=total_cents THEN 'paid' WHEN status='overdue' OR due_at<now() THEN 'overdue' ELSE 'partial' END,
  paid_at=CASE WHEN next_paid=total_cents THEN now() ELSE NULL END, updated_at=now()
  WHERE company_id=NEW.company_id AND id=NEW.invoice_id;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS service_invoice_payment_apply ON public.service_invoice_payments;
CREATE TRIGGER service_invoice_payment_apply AFTER INSERT ON public.service_invoice_payments FOR EACH ROW EXECUTE FUNCTION public.apply_service_invoice_payment();
CREATE OR REPLACE FUNCTION public.reject_service_payment_mutation() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN RAISE EXCEPTION 'Payment receipts are append-only' USING ERRCODE='42501'; END $fn$;
DROP TRIGGER IF EXISTS service_payment_immutable ON public.service_invoice_payments;
CREATE TRIGGER service_payment_immutable BEFORE UPDATE OR DELETE ON public.service_invoice_payments FOR EACH ROW EXECUTE FUNCTION public.reject_service_payment_mutation();
DROP TRIGGER IF EXISTS service_payment_no_truncate ON public.service_invoice_payments;
CREATE TRIGGER service_payment_no_truncate BEFORE TRUNCATE ON public.service_invoice_payments FOR EACH STATEMENT EXECUTE FUNCTION public.reject_service_payment_mutation();
DO $rls$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['service_invoices','service_invoice_payments'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_tenant_boundary',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO desk_app USING (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid) WITH CHECK (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid)',t||'_tenant_boundary',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,desk_app',t);
  EXECUTE format('GRANT SELECT,INSERT ON public.%I TO desk_app',t);
 END LOOP;
 GRANT UPDATE ON public.service_invoices TO desk_app;
END $rls$;
COMMIT;
