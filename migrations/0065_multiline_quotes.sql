-- #876: immutable multi-service price evidence on the canonical estimate.
-- Reuses existing quote identity, creation key, lifecycle, job/invoice totals and RLS.
BEGIN;
ALTER TABLE public.estimates ADD COLUMN IF NOT EXISTS multiline_snapshot jsonb;
ALTER TABLE public.estimates DROP CONSTRAINT IF EXISTS estimates_snapshot_shape_chk;
ALTER TABLE public.estimates ADD CONSTRAINT estimates_snapshot_shape_chk CHECK (
 CASE WHEN multiline_snapshot IS NULL THEN
  ((service_id IS NULL AND service_version IS NULL AND service_name IS NULL AND pricing_mode IS NULL AND rate_cents IS NULL AND duration_minutes IS NULL AND tax_rate_bps IS NULL AND creation_key IS NULL)
   OR (service_id IS NOT NULL AND service_version IS NOT NULL AND service_version>0 AND service_name IS NOT NULL
       AND pricing_mode IS NOT NULL AND pricing_mode IN ('fixed','hourly') AND rate_cents IS NOT NULL AND rate_cents BETWEEN 0 AND 100000000
       AND duration_minutes IS NOT NULL AND duration_minutes BETWEEN 5 AND 480 AND tax_rate_bps IS NOT NULL AND tax_rate_bps BETWEEN 0 AND 10000
       AND creation_key IS NOT NULL AND creation_key ~ '^[A-Za-z0-9_-]{1,128}$' AND currency IS NOT NULL
       AND subtotal_cents=CASE WHEN pricing_mode='fixed' THEN rate_cents::bigint ELSE (rate_cents::bigint*duration_minutes+30)/60 END
       AND tax_cents=(subtotal_cents::bigint*tax_rate_bps+5000)/10000))
 ELSE service_id IS NULL AND service_version IS NULL AND service_name IS NULL AND pricing_mode IS NULL AND rate_cents IS NULL AND duration_minutes IS NULL AND tax_rate_bps IS NULL
  AND creation_key IS NOT NULL AND creation_key ~ '^[A-Za-z0-9_-]{1,128}$' AND left(creation_key,8)<>'booking_'
  AND currency IS NOT NULL AND jsonb_typeof(multiline_snapshot)='object'
 END);
CREATE OR REPLACE FUNCTION public.guard_multiline_quote() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE
 s public.business_services%ROWTYPE;
 line jsonb; k text; line_id text; seen text[]:=ARRAY[]::text[];
 gross bigint:=0; net bigint:=0; expected_gross bigint; expected_discount bigint;
 quote_bps bigint; quote_discount bigint; allocation bigint;
 subtotal bigint:=0; tax bigint:=0; expected_tax bigint;
 line_subtotal bigint; line_tax bigint; line_total bigint;
 row_data record;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.multiline_snapshot IS DISTINCT FROM OLD.multiline_snapshot
   OR (OLD.multiline_snapshot IS NOT NULL AND
     (NEW.company_id,NEW.client_id,NEW.property_id,NEW.currency,NEW.subtotal_cents,NEW.tax_cents,NEW.total_cents,NEW.creation_key,NEW.expires_at,NEW.notes)
     IS DISTINCT FROM (OLD.company_id,OLD.client_id,OLD.property_id,OLD.currency,OLD.subtotal_cents,OLD.tax_cents,OLD.total_cents,OLD.creation_key,OLD.expires_at,OLD.notes))
  THEN RAISE EXCEPTION 'Multiline quote snapshot is immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.multiline_snapshot IS NULL THEN RETURN NEW; END IF;
 IF jsonb_typeof(NEW.multiline_snapshot) IS DISTINCT FROM 'object'
   OR NEW.multiline_snapshot->'version' IS DISTINCT FROM '1'::jsonb
   OR jsonb_typeof(NEW.multiline_snapshot->'discountBps') IS DISTINCT FROM 'number'
   OR coalesce(NEW.multiline_snapshot->>'discountBps','') !~ '^[0-9]{1,5}$'
   OR jsonb_typeof(NEW.multiline_snapshot->'lines') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'Invalid multiline quote snapshot' USING ERRCODE='23514'; END IF;
 quote_bps:=(NEW.multiline_snapshot->>'discountBps')::bigint;
 IF quote_bps>10000 OR jsonb_array_length(NEW.multiline_snapshot->'lines') NOT BETWEEN 1 AND 200
 THEN RAISE EXCEPTION 'Invalid multiline quote bounds' USING ERRCODE='23514'; END IF;
 -- Acquire the same catalogue locks as the application in a stable order.
 PERFORM id FROM public.business_services WHERE company_id=NEW.company_id
  AND id::text IN (SELECT x->>'serviceId' FROM jsonb_array_elements(NEW.multiline_snapshot->'lines') x)
  ORDER BY id FOR SHARE;
 FOR line IN SELECT value FROM jsonb_array_elements(NEW.multiline_snapshot->'lines') LOOP
  IF jsonb_typeof(line) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid quote line' USING ERRCODE='23514'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(line))<>16 THEN RAISE EXCEPTION 'Invalid quote line shape' USING ERRCODE='23514'; END IF;
  line_id:=line->>'id';
  IF jsonb_typeof(line->'id') IS DISTINCT FROM 'string' OR coalesce(line_id,'') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   OR line_id=ANY(seen) OR jsonb_typeof(line->'serviceId') IS DISTINCT FROM 'string'
   OR coalesce(line->>'serviceId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   OR jsonb_typeof(line->'serviceName') IS DISTINCT FROM 'string' OR jsonb_typeof(line->'pricingMode') IS DISTINCT FROM 'string'
  THEN RAISE EXCEPTION 'Invalid quote line identity' USING ERRCODE='23514'; END IF;
  seen:=array_append(seen,line_id);
  FOREACH k IN ARRAY ARRAY['durationMinutes','quantity','discountBps','taxBps','serviceVersion','rateCents','grossMinor','lineDiscountMinor','quoteDiscountMinor','subtotalMinor','taxMinor','totalMinor'] LOOP
   IF jsonb_typeof(line->k) IS DISTINCT FROM 'number' OR coalesce(line->>k,'') !~ '^[0-9]{1,10}$' OR (line->>k)::bigint>2147483647
   THEN RAISE EXCEPTION 'Invalid quote line amount' USING ERRCODE='23514'; END IF;
  END LOOP;
  IF (line->>'durationMinutes')::bigint NOT BETWEEN 5 AND 480 OR (line->>'quantity')::bigint NOT BETWEEN 1 AND 1000000
   OR (line->>'discountBps')::bigint>10000 OR (line->>'taxBps')::bigint>10000
  THEN RAISE EXCEPTION 'Invalid quote line bounds' USING ERRCODE='23514'; END IF;
  SELECT * INTO s FROM public.business_services WHERE company_id=NEW.company_id AND id=(line->>'serviceId')::uuid AND active FOR SHARE;
  IF NOT FOUND OR (s.version::bigint,s.name,s.pricing_mode,s.rate_cents::bigint,s.currency)
   IS DISTINCT FROM ((line->>'serviceVersion')::bigint,line->>'serviceName',line->>'pricingMode',(line->>'rateCents')::bigint,NEW.currency)
  THEN RAISE EXCEPTION 'Active catalogue line snapshot required' USING ERRCODE='23514'; END IF;
  expected_gross:=(CASE WHEN s.pricing_mode='fixed' THEN s.rate_cents::bigint ELSE (s.rate_cents::bigint*(line->>'durationMinutes')::bigint+30)/60 END)*(line->>'quantity')::bigint;
  IF expected_gross>2147483647 THEN RAISE EXCEPTION 'Quote exceeds supported range' USING ERRCODE='23514'; END IF;
  expected_discount:=(expected_gross*(line->>'discountBps')::bigint+5000)/10000;
  IF expected_gross IS DISTINCT FROM (line->>'grossMinor')::bigint OR expected_discount IS DISTINCT FROM (line->>'lineDiscountMinor')::bigint
  THEN RAISE EXCEPTION 'Quote line calculation mismatch' USING ERRCODE='23514'; END IF;
  gross:=gross+expected_gross; net:=net+expected_gross-expected_discount;
  IF gross>2147483647 OR net>2147483647 THEN RAISE EXCEPTION 'Quote exceeds supported range' USING ERRCODE='23514'; END IF;
 END LOOP;
 quote_discount:=(net*quote_bps+5000)/10000;
 -- Verify the same largest-remainder allocation, with stable ASCII line-ID tie-break.
 FOR row_data IN
  WITH base AS (SELECT value AS l,(value->>'grossMinor')::bigint-(value->>'lineDiscountMinor')::bigint AS amount FROM jsonb_array_elements(NEW.multiline_snapshot->'lines')),
  shares AS (SELECT l,amount,CASE WHEN net=0 THEN 0 ELSE quote_discount*amount/net END AS share,
   CASE WHEN net=0 THEN 0 ELSE quote_discount*amount%net END AS remainder FROM base),
  ranked AS (SELECT *,row_number() OVER (ORDER BY remainder DESC,(l->>'id') COLLATE "C") AS rn,sum(share) OVER () AS allocated FROM shares)
  SELECT l,amount,share+CASE WHEN rn<=quote_discount-allocated THEN 1 ELSE 0 END AS expected_allocation FROM ranked
 LOOP
  line:=row_data.l; allocation:=row_data.expected_allocation;
  line_subtotal:=row_data.amount-allocation;
  expected_tax:=(line_subtotal*(line->>'taxBps')::bigint+5000)/10000;
  line_tax:=(line->>'taxMinor')::bigint; line_total:=(line->>'totalMinor')::bigint;
  IF allocation IS DISTINCT FROM (line->>'quoteDiscountMinor')::bigint OR line_subtotal IS DISTINCT FROM (line->>'subtotalMinor')::bigint
   OR expected_tax IS DISTINCT FROM line_tax OR line_subtotal+line_tax IS DISTINCT FROM line_total
  THEN RAISE EXCEPTION 'Quote allocation or tax mismatch' USING ERRCODE='23514'; END IF;
  subtotal:=subtotal+line_subtotal; tax:=tax+line_tax;
 END LOOP;
 IF subtotal IS DISTINCT FROM NEW.subtotal_cents::bigint OR tax IS DISTINCT FROM NEW.tax_cents::bigint
  OR subtotal+tax IS DISTINCT FROM NEW.total_cents::bigint OR subtotal+tax>2147483647
 THEN RAISE EXCEPTION 'Quote aggregate calculation mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;
DROP TRIGGER IF EXISTS multiline_quote_guard ON public.estimates;
CREATE TRIGGER multiline_quote_guard BEFORE INSERT OR UPDATE ON public.estimates FOR EACH ROW EXECUTE FUNCTION public.guard_multiline_quote();
COMMIT;
