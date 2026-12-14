-- ============================================================
-- Migration 0039: drop the Titan Central sign-in tables (issue #471, removal plan in #620, step 4).
--
-- Central sign-in was removed from the app. Supercharged's own email and password login is the only login.
-- This drops what 0018, 0019, 0025 and 0029 created for it:
--   tables    desk_central_identity_links, central_sso_pending_logins, central_link_issued_nonces
--   functions app_central_desk_resolve_link, app_central_desk_find_link_companies, app_central_desk_create_link
--
-- 0018, 0019 and 0029 were operator-only, so some databases never had those objects. Every drop is IF EXISTS.
--
-- Safety stop: if any verified Central link is still on record, this migration stops before dropping anything,
-- so an operator can look first. Pending logins and nonces are short-lived and are dropped without a check.
--
-- ROLLBACK (run by hand only if this migration must be undone): see 0039_drop_central_signin.down.sql.
-- ============================================================
BEGIN;

DO $guard$
DECLARE
 linked bigint;
BEGIN
 IF to_regclass('public.desk_central_identity_links') IS NOT NULL THEN
  EXECUTE 'SELECT count(*) FROM desk_central_identity_links WHERE status = ''verified''' INTO linked;
  IF linked > 0 THEN
   RAISE EXCEPTION 'Migration 0039 stopped: % verified Central link(s) are still on record. Review them before dropping Central sign-in.', linked;
  END IF;
 END IF;
END $guard$;

DROP FUNCTION IF EXISTS app_central_desk_create_link(text, text, uuid, text);
DROP FUNCTION IF EXISTS app_central_desk_find_link_companies(text, text);
DROP FUNCTION IF EXISTS app_central_desk_resolve_link(text, text, uuid);

DROP TABLE IF EXISTS desk_central_identity_links;
DROP TABLE IF EXISTS central_sso_pending_logins;
DROP TABLE IF EXISTS central_link_issued_nonces;

COMMIT;
