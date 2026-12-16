-- #869: human-reviewed progression on the existing tenant-owned lead inbox.
BEGIN;
ALTER TABLE public.intake_leads ADD COLUMN IF NOT EXISTS lifecycle_state text NOT NULL DEFAULT 'discovered';
ALTER TABLE public.intake_leads ADD COLUMN IF NOT EXISTS lifecycle_revision integer NOT NULL DEFAULT 0;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.intake_leads'::regclass AND conname='intake_leads_lifecycle_chk') THEN
  ALTER TABLE public.intake_leads ADD CONSTRAINT intake_leads_lifecycle_chk CHECK (lifecycle_state IN ('discovered','qualified','decline','escalation') AND lifecycle_revision >= 0);
 END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.intake_lead_transition_receipts (
 company_id uuid NOT NULL,
 operation_id uuid NOT NULL,
 lead_id uuid NOT NULL,
 actor_user_id varchar NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 input_digest text NOT NULL CHECK(input_digest ~ '^[0-9a-f]{64}$'),
 from_state text NOT NULL CHECK(from_state IN ('discovered','qualified')),
 target_state text NOT NULL CHECK(target_state IN ('qualified','decline','escalation')),
 result_revision integer NOT NULL CHECK(result_revision>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,operation_id),
 UNIQUE(company_id,lead_id,result_revision),
 FOREIGN KEY(company_id,lead_id) REFERENCES public.intake_leads(company_id,id) ON DELETE RESTRICT,
 CHECK(from_state<>target_state)
);
ALTER TABLE public.intake_lead_transition_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intake_lead_transition_receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS intake_lead_receipts_read ON public.intake_lead_transition_receipts;
CREATE POLICY intake_lead_receipts_read ON public.intake_lead_transition_receipts FOR SELECT TO desk_app
 USING(company_id=nullif(current_setting('app.company_id',true),'')::uuid);
DROP POLICY IF EXISTS intake_lead_receipts_insert ON public.intake_lead_transition_receipts;
CREATE POLICY intake_lead_receipts_insert ON public.intake_lead_transition_receipts FOR INSERT TO desk_app
 WITH CHECK(company_id=nullif(current_setting('app.company_id',true),'')::uuid AND coalesce(public.business_actor_role(company_id,actor_user_id),'') IN ('owner','admin'));
REVOKE ALL ON public.intake_lead_transition_receipts FROM PUBLIC,desk_app;
GRANT SELECT ON public.intake_lead_transition_receipts TO desk_app;
GRANT INSERT(company_id,operation_id,lead_id,actor_user_id,input_digest,from_state,target_state,result_revision,reason) ON public.intake_lead_transition_receipts TO desk_app;
COMMIT;
