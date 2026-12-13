-- ============================================================
-- DOWN for migrations/0029_central_login_links.sql.
-- Removes the two link functions and the pending-login link columns.
-- In-flight "connect Titan Central" attempts are lost. Links already made stay in
-- desk_central_identity_links (0018) and keep working for sign-in.
-- ============================================================
BEGIN;
DROP FUNCTION IF EXISTS app_central_desk_create_link(text, text, uuid, text);
DROP FUNCTION IF EXISTS app_central_desk_find_link_companies(text, text);
ALTER TABLE central_sso_pending_logins DROP CONSTRAINT IF EXISTS central_sso_pending_logins_link_pair;
ALTER TABLE central_sso_pending_logins DROP COLUMN IF EXISTS link_company_id;
ALTER TABLE central_sso_pending_logins DROP COLUMN IF EXISTS link_user_id;
COMMIT;
