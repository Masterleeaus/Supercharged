-- DRAFT #931/#920: scoped supervised-output evidence. Not registered for deployment.
-- Output registration must be performed by the trusted domain output writer in its
-- transaction, never directly from request/model data. Verification is an independent
-- authenticated decision. No grant or permission may be issued from this migration.
BEGIN;
-- Draft only: an interruption ends the current epoch. A trusted writer must
-- establish a new ID after resumption; it must not reopen interrupted epochs.
CREATE TABLE public.autonomy_supervision_epochs (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 domain text NOT NULL CHECK (domain ~ '^[A-Za-z0-9._:-]{1,128}$'),
 action text NOT NULL CHECK (action ~ '^[A-Za-z0-9._:-]{1,128}$'),
 risk text NOT NULL CHECK (risk IN ('low','medium','high','critical')),
 policy_revision text NOT NULL CHECK (policy_revision ~ '^[A-Za-z0-9._:-]{1,128}$'),
 epoch_id text NOT NULL CHECK (epoch_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
 status text NOT NULL CHECK (status IN ('active','paused','ended','revoked')),
 started_at timestamptz NOT NULL,
 observed_through timestamptz NOT NULL CHECK (observed_through>=started_at),
 PRIMARY KEY(company_id,domain,action,risk,policy_revision,epoch_id)
);
CREATE UNIQUE INDEX autonomy_one_active_epoch ON public.autonomy_supervision_epochs(company_id,domain,action,risk,policy_revision) WHERE status='active';
ALTER TABLE public.autonomy_supervision_epochs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.autonomy_supervision_epochs FORCE ROW LEVEL SECURITY;
CREATE POLICY autonomy_epochs_tenant ON public.autonomy_supervision_epochs
 USING(company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK(company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.autonomy_supervision_epochs FROM PUBLIC,desk_app;
GRANT SELECT ON public.autonomy_supervision_epochs TO desk_app;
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
 supervision_epoch_id text,
 producer_id text,
 source_receipt_id text,
 source_validated boolean NOT NULL DEFAULT false,
 CHECK ((supervision_epoch_id IS NULL AND producer_id IS NULL AND source_receipt_id IS NULL) OR
  (supervision_epoch_id IS NOT NULL AND producer_id IS NOT NULL AND source_receipt_id IS NOT NULL
    AND producer_id ~ '^[A-Za-z0-9._:-]{1,128}$' AND source_receipt_id ~ '^[A-Za-z0-9._:-]{1,128}$')),
 FOREIGN KEY(company_id,domain,action,risk,policy_revision,supervision_epoch_id)
 REFERENCES public.autonomy_supervision_epochs(company_id,domain,action,risk,policy_revision,epoch_id),
 PRIMARY KEY(company_id,domain,action,risk,policy_revision,output_id)
);
CREATE UNIQUE INDEX autonomy_unique_epoch_receipt ON public.autonomy_output_evidence
(company_id,domain,action,risk,policy_revision,source_receipt_id)
WHERE supervision_epoch_id IS NOT NULL;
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
DECLARE actor_role text; target_version text; producer text; target_epoch text; source_valid boolean; prior integer; next_revision integer;
BEGIN
 IF p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid THEN RAISE EXCEPTION 'Tenant mismatch' USING ERRCODE='42501'; END IF;
 -- Serialize all mutations for the company/domain/action/risk/policy scope before row locks.
 PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_company,p_domain,p_action,p_risk,p_policy)::text,931));
 actor_role:=public.business_actor_role(p_company,p_actor);
 IF actor_role IS NULL OR actor_role NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Verification denied' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected<0 OR p_verdict IS NULL OR p_verdict NOT IN ('correct','incorrect','unconfirmed','disputed','revoked') THEN
  RAISE EXCEPTION 'Invalid verification' USING ERRCODE='22023';
 END IF;
 SELECT output_version,producer_id,supervision_epoch_id,source_validated INTO target_version,producer,target_epoch,source_valid FROM public.autonomy_output_evidence
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND output_id=p_output
 FOR UPDATE;
 IF NOT FOUND OR target_version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'Output missing or changed' USING ERRCODE='40001'; END IF;
 IF p_verdict='correct' AND target_epoch IS NOT NULL AND source_valid IS DISTINCT FROM true THEN RAISE EXCEPTION 'Source evidence not validated' USING ERRCODE='42501'; END IF;
 IF p_verdict='correct' AND producer IS NOT NULL AND producer=p_actor THEN RAISE EXCEPTION 'Independent verification required' USING ERRCODE='42501'; END IF;
 SELECT COALESCE(max(revision),0) INTO prior FROM public.autonomy_output_verifications
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND output_id=p_output;
 IF prior<>p_expected THEN RAISE EXCEPTION 'Verification changed' USING ERRCODE='40001'; END IF;
 next_revision:=prior+1;
 INSERT INTO public.autonomy_output_verifications(company_id,domain,action,risk,policy_revision,output_id,revision,verdict,verifier_id,verifier_role)
 VALUES(p_company,p_domain,p_action,p_risk,p_policy,p_output,next_revision,p_verdict,p_actor,actor_role);
 IF target_epoch IS NOT NULL AND p_verdict IN ('incorrect','disputed','revoked') THEN
  UPDATE public.autonomy_supervision_epochs SET status='revoked'
   WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND epoch_id=target_epoch AND status='active';
 END IF;
 RETURN next_revision;
END $fn$;
REVOKE ALL ON FUNCTION public.verify_autonomy_output(uuid,text,text,text,text,text,text,text,integer,text) FROM PUBLIC;
-- Intentionally no EXECUTE grant before authenticated verification route review.

-- The following lifecycle functions remain privileged draft ports. No EXECUTE
-- grants to desk_app until the trusted runtime/receipt/observer bindings are reviewed.
CREATE TABLE public.autonomy_supervision_observations (
 company_id uuid NOT NULL, domain text NOT NULL, action text NOT NULL, risk text NOT NULL,
 policy_revision text NOT NULL, epoch_id text NOT NULL, observation_id text NOT NULL,
 observer_id text NOT NULL, source_digest text NOT NULL CHECK(source_digest ~ '^[0-9a-f]{64}$'),
 observed_from timestamptz NOT NULL, observed_through timestamptz NOT NULL CHECK(observed_through>observed_from),
 PRIMARY KEY(company_id,domain,action,risk,policy_revision,observation_id),
 FOREIGN KEY(company_id,domain,action,risk,policy_revision,epoch_id)
 REFERENCES public.autonomy_supervision_epochs(company_id,domain,action,risk,policy_revision,epoch_id)
);
ALTER TABLE public.autonomy_supervision_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.autonomy_supervision_observations FORCE ROW LEVEL SECURITY;
CREATE POLICY autonomy_observations_tenant ON public.autonomy_supervision_observations
 USING(company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK(company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.autonomy_supervision_observations FROM PUBLIC,desk_app;
GRANT SELECT ON public.autonomy_supervision_observations TO desk_app;

CREATE FUNCTION public.record_autonomy_outcome(p_company uuid,p_domain text,p_action text,p_risk text,p_policy text,
 p_epoch text,p_output text,p_version text,p_producer text,p_receipt text,p_observed timestamptz,p_source_valid boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE current_epoch public.autonomy_supervision_epochs%ROWTYPE; old_output public.autonomy_output_evidence%ROWTYPE;
BEGIN
 IF p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid THEN RAISE EXCEPTION 'Tenant mismatch' USING ERRCODE='42501'; END IF;
 IF p_epoch IS NULL OR p_output IS NULL OR p_version IS NULL OR p_producer IS NULL OR p_receipt IS NULL OR p_observed IS NULL
 OR p_observed>clock_timestamp() OR p_source_valid IS NULL THEN RAISE EXCEPTION 'Invalid outcome source' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_company,p_domain,p_action,p_risk,p_policy)::text,931));
 SELECT * INTO old_output FROM public.autonomy_output_evidence
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND output_id=p_output;
 IF FOUND THEN
  IF old_output.output_version=p_version AND old_output.supervision_epoch_id=p_epoch AND old_output.producer_id=p_producer
    AND old_output.source_receipt_id=p_receipt AND old_output.observed_at=p_observed AND old_output.source_validated=p_source_valid
  THEN RETURN 'duplicate'; END IF;
  RAISE EXCEPTION 'Outcome identity changed' USING ERRCODE='40001';
 END IF;
 SELECT * INTO current_epoch FROM public.autonomy_supervision_epochs
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND status='active' FOR UPDATE;
 IF NOT FOUND THEN
  -- A new epoch can begin at an actual supervised outcome, but qualification
  -- still starts at the first independently verified correct outcome.
  INSERT INTO public.autonomy_supervision_epochs(company_id,domain,action,risk,policy_revision,epoch_id,status,started_at,observed_through)
  VALUES(p_company,p_domain,p_action,p_risk,p_policy,p_epoch,'active',p_observed,p_observed);
 ELSIF current_epoch.epoch_id<>p_epoch OR p_observed<current_epoch.started_at THEN
  RAISE EXCEPTION 'Supervision epoch changed' USING ERRCODE='40001';
 END IF;
 INSERT INTO public.autonomy_output_evidence(company_id,domain,action,risk,policy_revision,output_id,output_version,observed_at,final,supervised,
 supervision_epoch_id,producer_id,source_receipt_id,source_validated)
 VALUES(p_company,p_domain,p_action,p_risk,p_policy,p_output,p_version,p_observed,true,true,p_epoch,p_producer,p_receipt,p_source_valid);
 -- Recording an output never advances observed supervision or verifies correctness.
 RETURN 'recorded';
END $fn$;
REVOKE ALL ON FUNCTION public.record_autonomy_outcome(uuid,text,text,text,text,text,text,text,text,text,timestamptz,boolean) FROM PUBLIC,desk_app;

CREATE FUNCTION public.advance_autonomy_supervision(p_company uuid,p_domain text,p_action text,p_risk text,p_policy text,
 p_epoch text,p_observation text,p_observer text,p_digest text,p_from timestamptz,p_through timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE current_epoch public.autonomy_supervision_epochs%ROWTYPE; old_observation public.autonomy_supervision_observations%ROWTYPE;
BEGIN
 IF p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid THEN RAISE EXCEPTION 'Tenant mismatch' USING ERRCODE='42501'; END IF;
 IF p_epoch IS NULL OR p_observation IS NULL OR p_observer IS NULL OR p_digest IS NULL OR p_from IS NULL OR p_through IS NULL
 OR p_through<=p_from OR p_through>clock_timestamp() THEN RAISE EXCEPTION 'Invalid supervision observation' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_company,p_domain,p_action,p_risk,p_policy)::text,931));
 SELECT * INTO old_observation FROM public.autonomy_supervision_observations
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND observation_id=p_observation;
 IF FOUND THEN
  IF old_observation.epoch_id=p_epoch AND old_observation.observer_id=p_observer AND old_observation.source_digest=p_digest
   AND old_observation.observed_from=p_from AND old_observation.observed_through=p_through THEN RETURN 'duplicate'; END IF;
  RAISE EXCEPTION 'Observation identity changed' USING ERRCODE='40001';
 END IF;
 SELECT * INTO current_epoch FROM public.autonomy_supervision_epochs
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND epoch_id=p_epoch FOR UPDATE;
 IF NOT FOUND OR current_epoch.status<>'active' OR current_epoch.observed_through<>p_from THEN
  RAISE EXCEPTION 'Supervision interrupted or non-contiguous' USING ERRCODE='40001';
 END IF;
 INSERT INTO public.autonomy_supervision_observations VALUES(p_company,p_domain,p_action,p_risk,p_policy,p_epoch,p_observation,p_observer,p_digest,p_from,p_through);
 UPDATE public.autonomy_supervision_epochs SET observed_through=p_through
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND epoch_id=p_epoch;
 RETURN 'recorded';
END $fn$;
REVOKE ALL ON FUNCTION public.advance_autonomy_supervision(uuid,text,text,text,text,text,text,text,text,timestamptz,timestamptz) FROM PUBLIC,desk_app;

CREATE FUNCTION public.interrupt_autonomy_supervision(p_company uuid,p_domain text,p_action text,p_risk text,p_policy text,
 p_epoch text,p_actor text,p_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid
 OR public.business_actor_role(p_company,p_actor) IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 IF p_status IS NULL OR p_status NOT IN ('paused','revoked','ended') THEN RAISE EXCEPTION 'Invalid interruption' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_company,p_domain,p_action,p_risk,p_policy)::text,931));
 UPDATE public.autonomy_supervision_epochs SET status=p_status
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND epoch_id=p_epoch AND status='active';
 RETURN FOUND;
END $fn$;
REVOKE ALL ON FUNCTION public.interrupt_autonomy_supervision(uuid,text,text,text,text,text,text,text) FROM PUBLIC,desk_app;
COMMIT;
