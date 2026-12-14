-- #629: activate only the existing canonical work_orders and estimates models.
-- No donor app, no duplicate job/quote table. Unknown legacy currencies remain
-- null; those records cannot generate a job until reconciled by authorized staff.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'quote/job foundation requires restricted desk_app';
 END IF;
END $guard$;
CREATE UNIQUE INDEX IF NOT EXISTS properties_company_client_id_uidx ON public.properties(company_id,client_id,id);
CREATE TABLE IF NOT EXISTS public.work_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 client_id uuid NOT NULL, property_id uuid, title text NOT NULL,
 scope text, site_notes text, safety_notes text,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','scheduled','in_progress','completed','cancelled')),
 total_cents integer NOT NULL DEFAULT 0 CHECK(total_cents>=0),
 notes text, completed_at timestamptz, created_by uuid,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,id),
 FOREIGN KEY(company_id,client_id) REFERENCES public.clients(company_id,id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS public.estimates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 client_id uuid NOT NULL, property_id uuid, work_order_id uuid,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','sent','approved','declined','expired')),
 subtotal_cents integer NOT NULL DEFAULT 0 CHECK(subtotal_cents>=0),
 tax_cents integer NOT NULL DEFAULT 0 CHECK(tax_cents>=0),
 total_cents integer NOT NULL DEFAULT 0 CHECK(total_cents>=0),
 notes text, internal_notes text, sent_at timestamptz, expires_at timestamptz, created_by uuid,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,id),
 FOREIGN KEY(company_id,client_id) REFERENCES public.clients(company_id,id) ON DELETE RESTRICT
);
ALTER TABLE public.work_orders ADD COLUMN IF NOT EXISTS currency text;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS currency text;
CREATE UNIQUE INDEX IF NOT EXISTS work_orders_company_client_id_uidx ON public.work_orders(company_id,client_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS estimates_company_job_once_uidx ON public.estimates(company_id,work_order_id) WHERE work_order_id IS NOT NULL;
DO $constraints$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.work_orders'::regclass AND conname='work_orders_customer_property_fk') THEN
  ALTER TABLE public.work_orders ADD CONSTRAINT work_orders_customer_property_fk FOREIGN KEY(company_id,client_id,property_id) REFERENCES public.properties(company_id,client_id,id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.estimates'::regclass AND conname='estimates_customer_property_fk') THEN
  ALTER TABLE public.estimates ADD CONSTRAINT estimates_customer_property_fk FOREIGN KEY(company_id,client_id,property_id) REFERENCES public.properties(company_id,client_id,id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.estimates'::regclass AND conname='estimates_customer_job_fk') THEN
  ALTER TABLE public.estimates ADD CONSTRAINT estimates_customer_job_fk FOREIGN KEY(company_id,client_id,work_order_id) REFERENCES public.work_orders(company_id,client_id,id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.estimates'::regclass AND conname='estimates_total_consistency_chk') THEN
  ALTER TABLE public.estimates ADD CONSTRAINT estimates_total_consistency_chk CHECK(subtotal_cents::bigint+tax_cents::bigint=total_cents);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.work_orders'::regclass AND conname='work_orders_currency_chk') THEN
  ALTER TABLE public.work_orders ADD CONSTRAINT work_orders_currency_chk CHECK(currency IS NULL OR currency ~ '^[A-Z]{3}$');
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.estimates'::regclass AND conname='estimates_currency_chk') THEN
  ALTER TABLE public.estimates ADD CONSTRAINT estimates_currency_chk CHECK(currency IS NULL OR currency ~ '^[A-Z]{3}$');
 END IF;
END $constraints$;
CREATE OR REPLACE FUNCTION public.guard_sent_estimate() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
 IF TG_OP = 'INSERT' THEN
  IF NEW.status <> 'draft' OR NEW.work_order_id IS NOT NULL OR NEW.sent_at IS NOT NULL THEN
   RAISE EXCEPTION 'New quote must be a draft' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
 END IF;
 IF OLD.status <> 'draft' AND (NEW.id,NEW.company_id,NEW.client_id,NEW.property_id,NEW.subtotal_cents,NEW.tax_cents,NEW.total_cents,NEW.currency,NEW.notes,NEW.expires_at,NEW.sent_at,NEW.created_at)
 IS DISTINCT FROM (OLD.id,OLD.company_id,OLD.client_id,OLD.property_id,OLD.subtotal_cents,OLD.tax_cents,OLD.total_cents,OLD.currency,OLD.notes,OLD.expires_at,OLD.sent_at,OLD.created_at) THEN
  RAISE EXCEPTION 'Sent quote is immutable' USING ERRCODE='23514';
 END IF;
 IF OLD.status='draft' AND NEW.status='sent' AND (NEW.currency IS NULL OR (NEW.expires_at IS NOT NULL AND NEW.expires_at <= now())) THEN
  RAISE EXCEPTION 'Quote requires currency and valid expiry' USING ERRCODE='23514';
 END IF;
 IF OLD.status='draft' AND NEW.status='sent' THEN
  NEW.sent_at := now();
 ELSIF OLD.status='draft' AND NEW.sent_at IS NOT NULL THEN
  RAISE EXCEPTION 'Draft quote cannot have a sent timestamp' USING ERRCODE='23514';
 END IF;
 IF OLD.status='sent' AND NEW.status='expired' AND (OLD.expires_at IS NULL OR OLD.expires_at > now()) THEN
  RAISE EXCEPTION 'Quote has not expired' USING ERRCODE='23514';
 END IF;
 IF OLD.status='sent' AND NEW.status IN ('approved','declined') AND OLD.expires_at IS NOT NULL AND OLD.expires_at <= now() THEN
  RAISE EXCEPTION 'Quote expired' USING ERRCODE='23514';
 END IF;
 IF OLD.status <> NEW.status AND NOT ((OLD.status='draft' AND NEW.status='sent') OR (OLD.status='sent' AND NEW.status IN ('approved','declined','expired'))) THEN
  RAISE EXCEPTION 'Invalid quote transition' USING ERRCODE='23514';
 END IF;
 IF OLD.work_order_id IS DISTINCT FROM NEW.work_order_id THEN
  IF OLD.work_order_id IS NOT NULL OR OLD.status<>'approved' OR NEW.status<>'approved'
     OR NEW.currency IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.work_orders j
      WHERE j.company_id=NEW.company_id AND j.id=NEW.work_order_id
        AND j.client_id=NEW.client_id AND j.property_id IS NOT DISTINCT FROM NEW.property_id
        AND j.status='draft' AND j.total_cents=NEW.total_cents AND j.currency=NEW.currency
     ) THEN
   RAISE EXCEPTION 'Invalid quote job link' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS estimates_lifecycle_guard ON public.estimates;
CREATE TRIGGER estimates_lifecycle_guard BEFORE INSERT OR UPDATE ON public.estimates FOR EACH ROW EXECUTE FUNCTION public.guard_sent_estimate();
DO $rls$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['work_orders','estimates'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_tenant_boundary',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO desk_app USING (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid) WITH CHECK (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid)',t||'_tenant_boundary',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
  EXECUTE format('REVOKE DELETE,TRUNCATE ON public.%I FROM desk_app',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO desk_app',t);
 END LOOP;
END $rls$;
COMMIT;
