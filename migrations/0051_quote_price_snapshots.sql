-- #629: catalogue-backed immutable quote snapshots, retaining legacy quotes.
BEGIN;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS service_id uuid;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS service_version integer;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS service_name text;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS pricing_mode text;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS rate_cents integer;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS duration_minutes integer;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS tax_rate_bps integer;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS creation_key text;
CREATE UNIQUE INDEX IF NOT EXISTS estimates_company_creation_key_uidx ON public.estimates(company_id,creation_key) WHERE creation_key IS NOT NULL;
DO $constraints$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.estimates'::regclass AND conname='estimates_service_tenant_fk') THEN
  ALTER TABLE public.estimates ADD CONSTRAINT estimates_service_tenant_fk FOREIGN KEY(company_id,service_id) REFERENCES public.business_services(company_id,id) ON DELETE RESTRICT;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.estimates'::regclass AND conname='estimates_snapshot_shape_chk') THEN
  ALTER TABLE public.estimates ADD CONSTRAINT estimates_snapshot_shape_chk CHECK(
   (service_id IS NULL AND service_version IS NULL AND service_name IS NULL AND pricing_mode IS NULL AND rate_cents IS NULL AND duration_minutes IS NULL AND tax_rate_bps IS NULL AND creation_key IS NULL)
   OR (service_id IS NOT NULL AND service_version IS NOT NULL AND service_version>0 AND service_name IS NOT NULL
       AND pricing_mode IS NOT NULL AND pricing_mode IN ('fixed','hourly') AND rate_cents IS NOT NULL AND rate_cents BETWEEN 0 AND 100000000
       AND duration_minutes IS NOT NULL AND duration_minutes BETWEEN 5 AND 480 AND tax_rate_bps IS NOT NULL AND tax_rate_bps BETWEEN 0 AND 10000
       AND creation_key IS NOT NULL AND creation_key ~ '^[A-Za-z0-9_-]{1,128}$' AND currency IS NOT NULL
       AND subtotal_cents=CASE WHEN pricing_mode='fixed' THEN rate_cents::bigint ELSE (rate_cents::bigint*duration_minutes+30)/60 END
       AND tax_cents=(subtotal_cents::bigint*tax_rate_bps+5000)/10000));
 END IF;
END $constraints$;
CREATE OR REPLACE FUNCTION public.guard_quote_price_snapshot() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE s public.business_services%ROWTYPE;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.service_id IS NOT NULL AND (NEW.company_id,NEW.client_id,NEW.property_id,NEW.service_id,NEW.service_version,NEW.service_name,NEW.pricing_mode,NEW.rate_cents,NEW.duration_minutes,NEW.tax_rate_bps,NEW.currency,NEW.subtotal_cents,NEW.tax_cents,NEW.total_cents,NEW.creation_key,NEW.expires_at,NEW.notes)
   IS DISTINCT FROM (OLD.company_id,OLD.client_id,OLD.property_id,OLD.service_id,OLD.service_version,OLD.service_name,OLD.pricing_mode,OLD.rate_cents,OLD.duration_minutes,OLD.tax_rate_bps,OLD.currency,OLD.subtotal_cents,OLD.tax_cents,OLD.total_cents,OLD.creation_key,OLD.expires_at,OLD.notes) THEN
   RAISE EXCEPTION 'Catalogue quote snapshot is immutable' USING ERRCODE='23514';
  END IF;
  IF OLD.service_id IS NULL AND NEW.service_id IS NOT NULL THEN RAISE EXCEPTION 'Create a new catalogue quote' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.service_id IS NOT NULL THEN
  SELECT * INTO s FROM public.business_services WHERE company_id=NEW.company_id AND id=NEW.service_id AND active FOR SHARE;
  IF NOT FOUND OR (NEW.service_version,NEW.service_name,NEW.pricing_mode,NEW.rate_cents,NEW.currency)
   IS DISTINCT FROM (s.version,s.name,s.pricing_mode,s.rate_cents,s.currency) THEN
   RAISE EXCEPTION 'Active catalogue snapshot required' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS quote_price_snapshot_guard ON public.estimates;
CREATE TRIGGER quote_price_snapshot_guard BEFORE INSERT OR UPDATE ON public.estimates FOR EACH ROW EXECUTE FUNCTION public.guard_quote_price_snapshot();
CREATE OR REPLACE FUNCTION public.business_append_audit(p_company uuid,p_actor text,p_action text,p_resource uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor_role text; resource_type text;
BEGIN
 actor_role:=public.business_actor_role(p_company,p_actor);
 IF actor_role IS NULL OR actor_role NOT IN ('owner','admin') THEN
  RAISE EXCEPTION 'Business action denied' USING ERRCODE='42501';
 END IF;
 resource_type:=CASE p_action
  WHEN 'business.service.create' THEN 'business_service'
  WHEN 'business.service.replace' THEN 'business_service'
  WHEN 'business.quote.create' THEN 'estimate'
  WHEN 'business.quote.transition' THEN 'estimate'
  WHEN 'business.job.create' THEN 'work_order'
  WHEN 'business.job.transition' THEN 'work_order'
  WHEN 'business.visit.create' THEN 'visit'
  WHEN 'business.visit.assign' THEN 'visit'
  WHEN 'business.visit.transition' THEN 'visit'
  WHEN 'business.invoice.create' THEN 'service_invoice'
  WHEN 'business.invoice.transition' THEN 'service_invoice'
  WHEN 'business.payment.record' THEN 'service_invoice_payment'
  ELSE NULL END;
 IF resource_type IS NULL OR p_resource IS NULL THEN
  RAISE EXCEPTION 'Invalid business audit receipt' USING ERRCODE='23514';
 END IF;
 INSERT INTO public.audit_logs(company_id,user_id,action,resource_type,resource_id,metadata,severity)
 VALUES(p_company,p_actor,p_action,resource_type,p_resource::text,'{}'::jsonb,'info');
END $fn$;
REVOKE ALL ON FUNCTION public.business_append_audit(uuid,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_append_audit(uuid,text,text,uuid) TO desk_app;
COMMIT;
