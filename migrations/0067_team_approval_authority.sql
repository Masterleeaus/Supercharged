-- #489: Agent Team approval authority (owner decision, 16 December 2026).
-- Teams do routine work alone and ask before anything involving money. The company owner or an admin can
-- approve a team request; above a per-company amount only the owner can. The amount defaults to $1,000 and
-- only the owner can change it. desk_app reads the setting under row-level security and writes it only
-- through set_team_owner_approval_limit, which checks the live owner and records an audit receipt.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='desk_app' AND NOT rolsuper AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Team approval authority requires restricted desk_app';
 END IF;
 IF to_regprocedure('public.business_actor_role(uuid,text)') IS NULL THEN
  RAISE EXCEPTION 'Team approval authority requires business_actor_role';
 END IF;
 IF to_regclass('public.audit_logs') IS NULL THEN
  RAISE EXCEPTION 'Team approval authority requires canonical audit_logs';
 END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.company_team_approval_limits (
 company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
 owner_only_above_cents bigint NOT NULL CHECK (owner_only_above_cents BETWEEN 0 AND 100000000000),
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 updated_by varchar(255) NOT NULL CHECK (length(updated_by) BETWEEN 1 AND 255),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.company_team_approval_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_team_approval_limits FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS company_team_approval_limits_tenant ON public.company_team_approval_limits;
-- No TO clause: the policy also binds the functions below, which run as the table owner under FORCE. Grants, not
-- the policy, keep desk_app to SELECT.
CREATE POLICY company_team_approval_limits_tenant ON public.company_team_approval_limits FOR ALL
 USING (company_id=nullif(current_setting('app.company_id',true),'')::uuid)
 WITH CHECK (company_id=nullif(current_setting('app.company_id',true),'')::uuid);
REVOKE ALL ON public.company_team_approval_limits FROM PUBLIC,desk_app;
GRANT SELECT ON public.company_team_approval_limits TO desk_app;

-- Who may decide a team approval for this amount: 'allowed', 'owner_required' or 'forbidden'.
-- A null amount means the amount is unknown, and only the owner may approve it.
CREATE OR REPLACE FUNCTION public.team_approval_authority(p_company uuid,p_actor text,p_amount_cents bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor_role text; owner_only_above bigint;
BEGIN
 IF p_company IS NULL OR p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid THEN
  RAISE EXCEPTION 'Team approval authority denied' USING ERRCODE='42501';
 END IF;
 IF p_amount_cents IS NOT NULL AND p_amount_cents < 0 THEN
  RAISE EXCEPTION 'Invalid team approval amount' USING ERRCODE='22023';
 END IF;
 actor_role:=public.business_actor_role(p_company,p_actor);
 IF actor_role='owner' THEN RETURN 'allowed'; END IF;
 IF actor_role IS DISTINCT FROM 'admin' THEN RETURN 'forbidden'; END IF;
 SELECT l.owner_only_above_cents INTO owner_only_above FROM public.company_team_approval_limits l
  WHERE l.company_id=p_company FOR SHARE;
 owner_only_above:=COALESCE(owner_only_above,100000);
 IF p_amount_cents IS NULL OR p_amount_cents > owner_only_above THEN RETURN 'owner_required'; END IF;
 RETURN 'allowed';
END $fn$;
REVOKE ALL ON FUNCTION public.team_approval_authority(uuid,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_approval_authority(uuid,text,bigint) TO desk_app;

-- Owner-only change of the amount, with a revision check. p_expected_revision is null when no row exists yet.
CREATE OR REPLACE FUNCTION public.set_team_owner_approval_limit(p_company uuid,p_actor text,p_cents bigint,p_expected_revision integer)
RETURNS TABLE(owner_only_above_cents bigint,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE before_cents bigint; result_revision integer;
BEGIN
 IF p_company IS NULL OR p_company IS DISTINCT FROM nullif(current_setting('app.company_id',true),'')::uuid THEN
  RAISE EXCEPTION 'Team approval limit denied' USING ERRCODE='42501';
 END IF;
 IF public.business_actor_role(p_company,p_actor) IS DISTINCT FROM 'owner' THEN
  RAISE EXCEPTION 'Team approval limit denied' USING ERRCODE='42501';
 END IF;
 IF p_cents IS NULL OR p_cents NOT BETWEEN 0 AND 100000000000
  OR (p_expected_revision IS NOT NULL AND p_expected_revision < 1) THEN
  RAISE EXCEPTION 'Invalid team approval limit' USING ERRCODE='22023';
 END IF;
 IF p_expected_revision IS NULL THEN
  INSERT INTO public.company_team_approval_limits(company_id,owner_only_above_cents,updated_by)
  VALUES(p_company,p_cents,p_actor) ON CONFLICT (company_id) DO NOTHING
  RETURNING company_team_approval_limits.revision INTO result_revision;
  IF result_revision IS NULL THEN
   RAISE EXCEPTION 'Team approval limit changed' USING ERRCODE='40001';
  END IF;
  before_cents:=100000;
 ELSE
  SELECT l.owner_only_above_cents INTO before_cents FROM public.company_team_approval_limits l
   WHERE l.company_id=p_company AND l.revision=p_expected_revision FOR UPDATE;
  IF NOT FOUND THEN
   RAISE EXCEPTION 'Team approval limit changed' USING ERRCODE='40001';
  END IF;
  UPDATE public.company_team_approval_limits l
   SET owner_only_above_cents=p_cents,revision=l.revision+1,updated_by=p_actor,updated_at=now()
   WHERE l.company_id=p_company AND l.revision=p_expected_revision
   RETURNING l.revision INTO result_revision;
 END IF;
 INSERT INTO public.audit_logs(company_id,user_id,action,resource_type,resource_id,metadata,severity)
 VALUES(p_company,p_actor,'team.approval_limit.set','company_team_approval_limit',p_company::text,
  jsonb_build_object('fromCents',before_cents,'toCents',p_cents,'revision',result_revision),'info');
 RETURN QUERY SELECT p_cents,result_revision;
END $fn$;
REVOKE ALL ON FUNCTION public.set_team_owner_approval_limit(uuid,text,bigint,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_team_owner_approval_limit(uuid,text,bigint,integer) TO desk_app;
COMMIT;
