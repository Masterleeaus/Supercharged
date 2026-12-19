-- DRAFT #931/#920: scoped supervised-output evidence. Not registered for deployment.
-- Output registration must be performed by the trusted domain output writer in its
-- transaction, never directly from request/model data. Verification is an independent
-- authenticated decision. No grant or permission may be issued from this migration.
BEGIN;
-- Draft only: an interruption ends the current epoch. A trusted writer must
-- establish a new ID after resumption; it must not reopen interrupted epochs.
CREATE TABLE public.autonomy_supervision_epochs (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 domain text NOT NULL CHECK (domain ~ '^[A-Za-z0-9._:-]{1,128}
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
 CHECK ((supervision_epoch_id IS NULL AND producer_id IS NULL AND source_receipt_id IS NULL) OR
  (supervision_epoch_id IS NOT NULL AND producer_id IS NOT NULL AND source_receipt_id IS NOT NULL
    AND producer_id ~ '^[A-Za-z0-9._:-]{1,128}
);
CREATE UNIQUE INDEX autonomy_unique_epoch_receipt ON public.autonomy_output_evidence
(company_id,domain,action,risk,policy_revision,supervision_epoch_id,source_receipt_id)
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
DECLARE actor_role text; target_version text; producer text; prior integer; next_revision integer;
BEGIN
 actor_role:=public.business_actor_role(p_company,p_actor);
 IF actor_role IS NULL OR actor_role NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Verification denied' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected<0 OR p_verdict IS NULL OR p_verdict NOT IN ('correct','incorrect','unconfirmed','disputed','revoked') THEN
  RAISE EXCEPTION 'Invalid verification' USING ERRCODE='22023';
 END IF;
 SELECT output_version,producer_id INTO target_version,producer FROM public.autonomy_output_evidence
 WHERE company_id=p_company AND domain=p_domain AND action=p_action AND risk=p_risk AND policy_revision=p_policy AND output_id=p_output
 FOR UPDATE;
 IF NOT FOUND OR target_version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'Output missing or changed' USING ERRCODE='40001'; END IF;
 IF producer IS NOT NULL AND producer=p_actor THEN RAISE EXCEPTION 'Independent verification required' USING ERRCODE='42501'; END IF;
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
),
 action text NOT NULL CHECK (action ~ '^[A-Za-z0-9._:-]{1,128}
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
),
 risk text NOT NULL CHECK (risk IN ('low','medium','high','critical')),
 policy_revision text NOT NULL CHECK (policy_revision ~ '^[A-Za-z0-9._:-]{1,128}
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
),
 epoch_id text NOT NULL CHECK (epoch_id ~ '^[A-Za-z0-9._:-]{1,128}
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
),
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
 AND source_receipt_id ~ '^[A-Za-z0-9._:-]{1,128}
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
),
 action text NOT NULL CHECK (action ~ '^[A-Za-z0-9._:-]{1,128}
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
),
 risk text NOT NULL CHECK (risk IN ('low','medium','high','critical')),
 policy_revision text NOT NULL CHECK (policy_revision ~ '^[A-Za-z0-9._:-]{1,128}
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
),
 epoch_id text NOT NULL CHECK (epoch_id ~ '^[A-Za-z0-9._:-]{1,128}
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
),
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
)),
 FOREIGN KEY(company_id,domain,action,risk,policy_revision,supervision_epoch_id)
 REFERENCES public.autonomy_supervision_epochs(company_id,domain,action,risk,policy_revision,epoch_id),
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
),
 action text NOT NULL CHECK (action ~ '^[A-Za-z0-9._:-]{1,128}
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
),
 risk text NOT NULL CHECK (risk IN ('low','medium','high','critical')),
 policy_revision text NOT NULL CHECK (policy_revision ~ '^[A-Za-z0-9._:-]{1,128}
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
),
 epoch_id text NOT NULL CHECK (epoch_id ~ '^[A-Za-z0-9._:-]{1,128}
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
),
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
