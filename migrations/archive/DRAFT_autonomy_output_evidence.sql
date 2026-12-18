-- DRAFT #931/#920: scoped supervised-output evidence. Not registered for deployment.
-- Output registration must be performed by the trusted domain output writer in its
-- transaction, never directly from request/model data. Verification is an independent
-- authenticated decision. No grant or permission may be issued from this migration.
BEGIN;
CREATE TABLE public.autonomy_output_evidence (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 domain text NOT NULL CHECK (domain ~ '^[A-Za-z0-9._:-]{1,128}$'),
 action text NOT NULL CHECK (action ~ '^[A-Za-z0-9._:-]{1,128}$'),
 risk text NOT NULL CHECK (risk IN ('low','medium','high','critical')),
 policy_revision text NOT NULL CHECK (policy_revision ~ '^[A-Za-z0-9._:-]{1,128}$'),
 output_id text NOT NULL CHECK (output_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
 output_version text NOT NULL CHECK (output_version ~ '^[A-Za-z0-9._:-]{1,128}$'),
 observed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 final boolean NOT NULL,
 supervised boolean NOT NULL,
 PRIMARY KEY(company_id,domain,action,risk,policy_revision,output_id)
);
CREATE TABLE public.autonomy_output_verifications (
 company_id uuid NOT NULL,
 domain text NOT NULL,
 action text NOT NULL,
 risk text NOT NULL,
 policy_revision text NOT NULL,
 output_id text NOT NULL,
 revision integer NOT NULL CHECK (revision>0),
 verdict text NOT NULL CHECK(verdict IN ('correct','incorrect','unconfirmed','disputed','revoked')),
 verifier_id text NOT NULL,
 verifier_role text NOT NULL CHECK(verifier_role IN ('owner','admin')),
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(company_id,domain,action,risk,policy_revision,output_id,revision),
 FOREIGN KEY(company_id,domain,action,risk,policy_revision,output_id)
 REFERENCES public.autonomy_output_evidence(company_id,domain,action,risk,policy_revision,output_id) ON DELETE CASCADE
);
ALTER TABLE public.autonomy_output_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.autonomy_output_evidence FORCE ROW LEVEL SECURITY;
ALTER TABLE public.autonomy_output_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.autonomy_output_verifications FORCE ROW LEVEL SECURITY;
CREATE POLICY autonomy_outputs_tenant ON public.autonomy_output_evidence
 USING(company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK(company_id=nullif(current_setting('app.company_id',true),'')::uuid);
CREATE POLICY autonomy_verifications_tenant ON public.autonomy_output_verifications
 USING(company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK(company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.autonomy_output_evidence,public.autonomy_output_verifications FROM PUBLIC,desk_app;
GRANT SELECT ON public.autonomy_output_evidence,public.autonomy_output_verifications TO desk_app;
-- Server-only registration port. Use a canonical logical output ID, not a retry ID.
-- No direct registration grant to desk_app until the actual writer is integrated.
-- An immutable output version cannot be overwritten to inflate the correct count.
CREATE FUNCTION public.verify_autonomy_output(p_company uuid,p_actor text,p_domain text,p_action text,p_risk text,p_policy text,p_output text,p_version text,p_expected integer,p_verdict text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor_role text; target_version text; prior integer; next_revision integer;
BEGIN
 actor_role:=public.business_actor_role(p_company,p_actor);
 IF actor_role IS NULL OR actor_role NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Verification denied' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected<0 OR p_verdict IS NULL OR p_verdict NOT IN ('correct','incorrect','unconfirmed','disputed','revoked') THEN
  RAISE EXCEPTION 'Invalid verification' USING ERRCODE='22023';
 END IF;
 SELECT output_version INTO target_version FROM public.autonomy_output_evidence
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND output_id=p_output
 FOR UPDATE;
 IF NOT FOUND OR target_version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'Output missing or changed' USING ERRCODE='40001'; END IF;
 SELECT COALESCE(max(revision),0) INTO prior FROM public.autonomy_output_verifications
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND output_id=p_output;
 IF prior<>p_expected THEN RAISE EXCEPTION 'Verification changed' USING ERRCODE='40001'; END IF;
 next_revision:=prior+1;
 INSERT INTO public.autonomy_output_verifications(company_id,domain,action,risk,policy_revision,output_id,revision,verdict,verifier_id,verifier_role)
 VALUES(p_company,p_domain,p_action,p_risk,p_policy,p_output,next_revision,p_verdict,p_actor,actor_role);
 RETURN next_revision;
END $fn$;
REVOKE ALL ON FUNCTION public.verify_autonomy_output(uuid,text,text,text,text,text,text,text,integer,text) FROM PUBLIC;
-- Intentionally no EXECUTE grant before authenticated verification route review.
COMMIT;
