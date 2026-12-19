-- #1115: owner-confirmed Australian direct payment instructions for service invoices.
-- This records instructions only. It does not move money or confirm settlement.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls)
 OR to_regclass('public.service_invoices') IS NULL
 OR to_regclass('public.user_company_memberships') IS NULL
 OR to_regclass('public.audit_logs') IS NULL THEN
  RAISE EXCEPTION 'Direct payment instructions require the canonical restricted business boundary';
 END IF;
END $guard$;

CREATE TABLE IF NOT EXISTS public.service_payment_method_versions (
 id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 method text NOT NULL CHECK(method IN ('cash','payid','bank_transfer')),
 version integer NOT NULL CHECK(version>0),
 enabled boolean NOT NULL,
 currency text NOT NULL CHECK(currency='AUD'),
 recipient_name text NOT NULL DEFAULT '' CHECK(length(recipient_name)<=200),
 payid_value text CHECK(payid_value IS NULL OR length(payid_value) BETWEEN 1 AND 254),
 bank_bsb text CHECK(bank_bsb IS NULL OR bank_bsb ~ '^[0-9]{6}$'),
 bank_account_number text CHECK(bank_account_number IS NULL OR bank_account_number ~ '^[0-9]{6,10}$'),
 payment_terms text NOT NULL DEFAULT '' CHECK(length(payment_terms)<=2000),
 verified_by text NOT NULL CHECK(length(verified_by) BETWEEN 1 AND 255),
 verified_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,method,version),
 CHECK((method='cash' AND payid_value IS NULL AND bank_bsb IS NULL AND bank_account_number IS NULL)
    OR (method='payid' AND bank_bsb IS NULL AND bank_account_number IS NULL)
    OR (method='bank_transfer' AND payid_value IS NULL)),
 CHECK(payid_value IS NULL OR payid_value !~ '[[:cntrl:]]'),
 CHECK(recipient_name !~ '[[:cntrl:]]'),
 CHECK(NOT enabled OR (length(btrim(recipient_name)) BETWEEN 1 AND 200 AND
    ((method='cash' AND payid_value IS NULL AND bank_bsb IS NULL AND bank_account_number IS NULL)
     OR (method='payid' AND payid_value IS NOT NULL AND length(btrim(payid_value)) BETWEEN 1 AND 254)
     OR (method='bank_transfer' AND bank_bsb IS NOT NULL AND bank_account_number IS NOT NULL))))
);

CREATE TABLE IF NOT EXISTS public.service_payment_method_current (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
 method text NOT NULL CHECK(method IN ('cash','payid','bank_transfer')),
 version integer NOT NULL CHECK(version>0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,method),
 FOREIGN KEY(company_id,method,version)
   REFERENCES public.service_payment_method_versions(company_id,method,version) ON DELETE RESTRICT
);

-- An issued invoice points at immutable version rows. Changing settings cannot redirect an old invoice.
CREATE TABLE IF NOT EXISTS public.service_invoice_payment_instructions (
 company_id uuid NOT NULL,
 invoice_id uuid NOT NULL,
 method text NOT NULL CHECK(method IN ('cash','payid','bank_transfer')),
 version integer NOT NULL CHECK(version>0),
 captured_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,invoice_id,method),
 FOREIGN KEY(company_id,invoice_id)
   REFERENCES public.service_invoices(company_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(company_id,method,version)
   REFERENCES public.service_payment_method_versions(company_id,method,version) ON DELETE RESTRICT
);

CREATE OR REPLACE FUNCTION public.reject_service_payment_instruction_mutation()
RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN RAISE EXCEPTION 'Payment method versions and invoice instructions are immutable' USING ERRCODE='42501'; END $fn$;
DROP TRIGGER IF EXISTS service_payment_method_version_immutable ON public.service_payment_method_versions;
CREATE TRIGGER service_payment_method_version_immutable BEFORE UPDATE OR DELETE ON public.service_payment_method_versions
 FOR EACH ROW EXECUTE FUNCTION public.reject_service_payment_instruction_mutation();
DROP TRIGGER IF EXISTS service_payment_method_version_no_truncate ON public.service_payment_method_versions;
CREATE TRIGGER service_payment_method_version_no_truncate BEFORE TRUNCATE ON public.service_payment_method_versions
 FOR EACH STATEMENT EXECUTE FUNCTION public.reject_service_payment_instruction_mutation();
DROP TRIGGER IF EXISTS service_invoice_payment_instructions_immutable ON public.service_invoice_payment_instructions;
CREATE TRIGGER service_invoice_payment_instructions_immutable BEFORE UPDATE OR DELETE ON public.service_invoice_payment_instructions
 FOR EACH ROW EXECUTE FUNCTION public.reject_service_payment_instruction_mutation();
DROP TRIGGER IF EXISTS service_invoice_payment_instructions_no_truncate ON public.service_invoice_payment_instructions;
CREATE TRIGGER service_invoice_payment_instructions_no_truncate BEFORE TRUNCATE ON public.service_invoice_payment_instructions
 FOR EACH STATEMENT EXECUTE FUNCTION public.reject_service_payment_instruction_mutation();

CREATE OR REPLACE FUNCTION public.capture_service_invoice_payment_instructions()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE tenant uuid;
BEGIN
 tenant:=nullif(current_setting('app.company_id',true),'')::uuid;
 -- Administrative disposable-test and migration sessions may update invoices without an app scope;
 -- restricted application sessions cannot because service_invoices is RLS protected.
 IF tenant IS NULL THEN RETURN NEW; END IF;
 IF NEW.company_id IS DISTINCT FROM tenant THEN
  RAISE EXCEPTION 'Invoice company scope required' USING ERRCODE='42501';
 END IF;
 IF OLD.status='draft' AND NEW.status='sent' THEN
  INSERT INTO public.service_invoice_payment_instructions(company_id,invoice_id,method,version)
  SELECT NEW.company_id,NEW.id,c.method,c.version
  FROM public.service_payment_method_current c
  JOIN public.service_payment_method_versions v USING(company_id,method,version)
  WHERE c.company_id=NEW.company_id AND v.enabled AND v.currency=NEW.currency;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.capture_service_invoice_payment_instructions() FROM PUBLIC;
DROP TRIGGER IF EXISTS service_invoice_payment_instructions_capture ON public.service_invoices;
CREATE TRIGGER service_invoice_payment_instructions_capture AFTER UPDATE OF status ON public.service_invoices
 FOR EACH ROW EXECUTE FUNCTION public.capture_service_invoice_payment_instructions();

DO $rls$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['service_payment_method_versions','service_payment_method_current','service_invoice_payment_instructions'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_tenant_boundary',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO desk_app USING (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid) WITH CHECK (company_id=nullif(current_setting(''app.company_id'',true),'''')::uuid)',t||'_tenant_boundary',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,desk_app',t);
 END LOOP;
 GRANT SELECT ON public.service_payment_method_versions TO desk_app;
 GRANT SELECT ON public.service_payment_method_current TO desk_app;
 GRANT SELECT ON public.service_invoice_payment_instructions TO desk_app;
END $rls$;

-- The application route also checks owner membership. Keep that check at the database write boundary
-- so no admin-only path, direct query or stale UI role can replace a payout recipient.
CREATE OR REPLACE FUNCTION public.business_store_service_payment_method(
 p_company uuid,p_actor text,p_method text,p_enabled boolean,p_currency text,p_recipient_name text,
 p_payid_value text,p_bank_bsb text,p_bank_account_number text,p_payment_terms text,p_confirmed boolean
) RETURNS TABLE(setting_id uuid,setting_version integer,created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE old_row public.service_payment_method_versions%ROWTYPE; next_version integer; new_id uuid;
BEGIN
 IF p_company IS NULL OR p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid
 OR p_actor IS NULL OR public.business_actor_role(p_company,p_actor) IS DISTINCT FROM 'owner' THEN
  RAISE EXCEPTION 'Owner payment settings required' USING ERRCODE='42501';
 END IF;
 IF p_method NOT IN ('cash','payid','bank_transfer') OR p_enabled IS NULL OR p_currency IS DISTINCT FROM 'AUD'
 OR p_recipient_name IS NULL OR length(p_recipient_name)>200 OR p_payment_terms IS NULL OR length(p_payment_terms)>2000
 OR p_recipient_name ~ '[[:cntrl:]]' OR p_payment_terms ~ '[[:cntrl:]]'
 OR (p_payid_value IS NOT NULL AND p_payid_value ~ '[[:cntrl:]]')
 OR (p_enabled AND p_confirmed IS DISTINCT FROM true) THEN
  RAISE EXCEPTION 'Invalid payment method settings' USING ERRCODE='23514';
 END IF;
 IF p_method='cash' AND (p_payid_value IS NOT NULL OR p_bank_bsb IS NOT NULL OR p_bank_account_number IS NOT NULL) THEN
  RAISE EXCEPTION 'Invalid cash settings' USING ERRCODE='23514';
 ELSIF p_method='payid' AND (p_bank_bsb IS NOT NULL OR p_bank_account_number IS NOT NULL OR (p_enabled AND (p_payid_value IS NULL OR length(btrim(p_payid_value)) NOT BETWEEN 1 AND 254))) THEN
  RAISE EXCEPTION 'Invalid PayID settings' USING ERRCODE='23514';
 ELSIF p_method='bank_transfer' AND (p_payid_value IS NOT NULL OR (p_enabled AND (p_bank_bsb !~ '^[0-9]{6}$' OR p_bank_account_number !~ '^[0-9]{6,10}$'))) THEN
  RAISE EXCEPTION 'Invalid bank transfer settings' USING ERRCODE='23514';
 END IF;
 IF p_enabled AND length(btrim(p_recipient_name)) NOT BETWEEN 1 AND 200 THEN
  RAISE EXCEPTION 'Expected recipient is required' USING ERRCODE='23514';
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text||':'||p_method,0));
 SELECT v.* INTO old_row FROM public.service_payment_method_current c
 JOIN public.service_payment_method_versions v USING(company_id,method,version)
 WHERE c.company_id=p_company AND c.method=p_method FOR UPDATE OF c;
 IF FOUND AND (old_row.enabled,old_row.currency,old_row.recipient_name,old_row.payid_value,old_row.bank_bsb,
   old_row.bank_account_number,old_row.payment_terms,old_row.verified_by)
   IS NOT DISTINCT FROM (p_enabled,p_currency,p_recipient_name,p_payid_value,p_bank_bsb,p_bank_account_number,p_payment_terms,p_actor) THEN
  RETURN QUERY SELECT old_row.id,old_row.version,false; RETURN;
 END IF;
 next_version:=CASE WHEN FOUND THEN old_row.version+1 ELSE 1 END;
 INSERT INTO public.service_payment_method_versions(company_id,method,version,enabled,currency,recipient_name,
   payid_value,bank_bsb,bank_account_number,payment_terms,verified_by,verified_at)
 VALUES(p_company,p_method,next_version,p_enabled,p_currency,p_recipient_name,p_payid_value,p_bank_bsb,
   p_bank_account_number,p_payment_terms,p_actor,clock_timestamp()) RETURNING service_payment_method_versions.id INTO new_id;
 INSERT INTO public.service_payment_method_current(company_id,method,version,updated_at)
 VALUES(p_company,p_method,next_version,clock_timestamp())
 ON CONFLICT(company_id,method) DO UPDATE SET version=EXCLUDED.version,updated_at=EXCLUDED.updated_at;
 INSERT INTO public.audit_logs(company_id,user_id,action,resource_type,resource_id,metadata,severity)
 VALUES(p_company,p_actor,'business.payment_method.replace','service_payment_method_version',new_id::text,
   jsonb_build_object('method',p_method,'version',next_version,'enabled',p_enabled), 'info');
 RETURN QUERY SELECT new_id,next_version,true;
END $fn$;
REVOKE ALL ON FUNCTION public.business_store_service_payment_method(uuid,text,text,boolean,text,text,text,text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_store_service_payment_method(uuid,text,text,boolean,text,text,text,text,text,text,boolean) TO desk_app;
COMMIT;
