-- Migration 0029: Central sign-in without a company claim, and self-service account linking.
--
-- Needs 0018 (desk_central_identity_links) and 0019 (central_sso_pending_logins) first.
-- Operator action only, like 0018 and 0019: not run by scripts/run-safe-migration.mjs.
--
-- 1. central_sso_pending_logins gains two nullable link columns. They hold the server-side intent
--    of a signed-in Supercharged user who is connecting their Central identity ("link mode").
--    They are set only by POST /api/auth/central/link, after the native session is verified.
-- 2. app_central_desk_find_link_companies(issuer, subject): the companies where this Central
--    identity has a verified link to an active member. Used at sign-in when no company claim is
--    configured. Returns company ids only.
-- 3. app_central_desk_create_link(issuer, subject, company, user): creates or re-verifies one link
--    for the signed-in user. Runs inside withTenant (app.company_id must equal the company).
--    Refuses when the identity is already linked to another user in that company, or the user is
--    already linked to another identity from the same issuer in that company.
--
-- Operator grants after review (role names depend on the deployment):
--   GRANT SELECT, INSERT, DELETE ON central_sso_pending_logins TO <app login role>;  -- unchanged from 0019
--   GRANT EXECUTE ON FUNCTION app_central_desk_find_link_companies(text,text) TO <app login role>;
--   GRANT EXECUTE ON FUNCTION app_central_desk_create_link(text,text,uuid,text) TO desk_app;
--   GRANT EXECUTE ON FUNCTION app_central_desk_resolve_link(text,text,uuid) TO desk_app;   -- from 0018
BEGIN;

ALTER TABLE central_sso_pending_logins
  ADD COLUMN IF NOT EXISTS link_user_id varchar(255) CHECK (link_user_id IS NULL OR length(link_user_id) BETWEEN 1 AND 255),
  ADD COLUMN IF NOT EXISTS link_company_id uuid;

DO $chk$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'central_sso_pending_logins_link_pair') THEN
  ALTER TABLE central_sso_pending_logins ADD CONSTRAINT central_sso_pending_logins_link_pair
   CHECK ((link_user_id IS NULL) = (link_company_id IS NULL));
 END IF;
END $chk$;

CREATE OR REPLACE FUNCTION app_central_desk_find_link_companies(p_issuer text, p_subject text)
RETURNS TABLE(company_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
 SELECT DISTINCT l.company_id
 FROM desk_central_identity_links l
 JOIN user_company_memberships m ON m.user_id = l.user_id AND m.company_id = l.company_id
 JOIN users u ON u.id::text = l.user_id
 WHERE l.issuer = p_issuer AND l.subject = p_subject AND l.status = 'verified'
   AND u.is_active IS TRUE AND u.is_deleted IS FALSE AND u.deleted_at IS NULL
 LIMIT 3
$$;
REVOKE ALL ON FUNCTION app_central_desk_find_link_companies(text, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION app_central_desk_create_link(p_issuer text, p_subject text, p_company_id uuid, p_user_id text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE
 existing desk_central_identity_links%ROWTYPE;
BEGIN
 IF p_company_id IS DISTINCT FROM nullif(current_setting('app.company_id', true), '')::uuid THEN
  RETURN false;
 END IF;
 IF length(coalesce(p_issuer, '')) NOT BETWEEN 8 AND 256 OR length(coalesce(p_subject, '')) NOT BETWEEN 1 AND 256
    OR length(coalesce(p_user_id, '')) NOT BETWEEN 1 AND 255 THEN
  RETURN false;
 END IF;
 -- The user must be an active member of this company.
 IF NOT EXISTS (
  SELECT 1 FROM user_company_memberships m JOIN users u ON u.id::text = m.user_id
  WHERE m.user_id = p_user_id AND m.company_id = p_company_id
    AND u.is_active IS TRUE AND u.is_deleted IS FALSE AND u.deleted_at IS NULL
 ) THEN
  RETURN false;
 END IF;
 -- One Central identity per user per issuer and company.
 IF EXISTS (
  SELECT 1 FROM desk_central_identity_links
  WHERE issuer = p_issuer AND company_id = p_company_id AND user_id = p_user_id
    AND subject <> p_subject AND status = 'verified'
 ) THEN
  RETURN false;
 END IF;
 SELECT * INTO existing FROM desk_central_identity_links
  WHERE issuer = p_issuer AND subject = p_subject AND company_id = p_company_id FOR UPDATE;
 IF NOT FOUND THEN
  INSERT INTO desk_central_identity_links (issuer, subject, company_id, user_id, status, revision)
  VALUES (p_issuer, p_subject, p_company_id, p_user_id, 'verified', 1);
  RETURN true;
 END IF;
 IF existing.user_id = p_user_id THEN
  IF existing.status <> 'verified' THEN
   UPDATE desk_central_identity_links SET status = 'verified', revision = revision + 1
    WHERE issuer = p_issuer AND subject = p_subject AND company_id = p_company_id;
  END IF;
  RETURN true;
 END IF;
 -- A revoked link to another user may move to this user; a verified one may not.
 IF existing.status = 'revoked' THEN
  UPDATE desk_central_identity_links SET user_id = p_user_id, status = 'verified', revision = revision + 1
   WHERE issuer = p_issuer AND subject = p_subject AND company_id = p_company_id;
  RETURN true;
 END IF;
 RETURN false;
END
$$;
REVOKE ALL ON FUNCTION app_central_desk_create_link(text, text, uuid, text) FROM PUBLIC;

COMMIT;
