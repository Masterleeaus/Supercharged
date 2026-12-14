-- Rollback for 0039_drop_central_signin.sql. Puts back the Central tables and the rows archived by 0039.
--
-- Written plan:
-- 1. This file recreates central_link_issued_nonces, the one Central table the safe runner applied (0025), and
--    restores its archived rows.
-- 2. The other objects came from operator-only migrations. To restore them, an operator re-applies, in order,
--    0018_central_sso_company_links.sql, 0019_central_sso_pending_logins.sql and 0029_central_login_links.sql,
--    then runs this file again. Any of those tables that exists gets its archived rows back; one that does not
--    exist is skipped.
-- 3. Rows already present are kept (ON CONFLICT DO NOTHING), so running this file twice is safe.
-- 4. The archive tables are left in place, so the history is never lost.
-- 5. The app code that used these tables was removed in the same change set; restoring the tables alone does not
--    bring Central sign-in back.
BEGIN;
CREATE TABLE IF NOT EXISTS central_link_issued_nonces (
 nonce text PRIMARY KEY CHECK (length(nonce) BETWEEN 22 AND 128),
 expires_at_seconds bigint NOT NULL CHECK (expires_at_seconds > 0)
);
CREATE INDEX IF NOT EXISTS central_link_issued_nonces_expiry_idx
 ON central_link_issued_nonces (expires_at_seconds);
REVOKE ALL ON central_link_issued_nonces FROM PUBLIC;

DO $restore$
DECLARE
 t text;
BEGIN
 IF to_regclass('central_signin_archive') IS NULL THEN
  RETURN;
 END IF;
 FOREACH t IN ARRAY ARRAY['desk_central_identity_links','central_sso_pending_logins','central_link_issued_nonces'] LOOP
  IF to_regclass(t) IS NOT NULL THEN
   EXECUTE format(
    'INSERT INTO %1$I SELECT (jsonb_populate_record(NULL::%1$I, a.row_data)).* FROM central_signin_archive a WHERE a.source_table = %2$L ON CONFLICT DO NOTHING',
    t, t);
  END IF;
 END LOOP;
END $restore$;
COMMIT;
