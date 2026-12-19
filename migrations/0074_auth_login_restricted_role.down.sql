-- Rollback for 0074. Removes the auth_login policies and grants, then the role.
-- Fails closed if any login user is still a member: revoke those memberships first.
-- The 0071 desk_app restrictions are not changed by this rollback.
BEGIN;
DROP POLICY IF EXISTS auth_login_credential_access ON public.refresh_tokens;
DROP POLICY IF EXISTS auth_login_credential_access ON public.otp_verifications;
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.otp_verifications, public.refresh_tokens FROM auth_login;
REVOKE SELECT (id, email, password) ON public.users FROM auth_login;
REVOKE UPDATE (password, updated_at) ON public.users FROM auth_login;
DO $drop$
DECLARE role_oid oid;
BEGIN
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid WHERE r.rolname = 'auth_login')
 THEN RAISE EXCEPTION 'auth_login still has members; revoke their membership before rollback'; END IF;
 SELECT oid INTO role_oid FROM pg_roles WHERE rolname = 'auth_login';
 IF role_oid IS NOT NULL AND EXISTS (
   SELECT 1 FROM pg_shdepend
   WHERE refclassid = 'pg_authid'::regclass AND refobjid = role_oid AND deptype = 'o'
 ) THEN RAISE EXCEPTION 'auth_login owns database objects; transfer ownership before rollback'; END IF;
END $drop$;
-- Remove any remaining ACL/default-privilege dependencies granted through this dedicated role.
DROP OWNED BY auth_login;
DROP ROLE IF EXISTS auth_login;
COMMIT;
