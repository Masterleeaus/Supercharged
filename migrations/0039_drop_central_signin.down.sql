-- Rollback for 0039_drop_central_signin.sql. Puts back the empty Central tables; the rows that were dropped
-- do not come back.
--
-- Written plan:
-- 1. This file recreates central_link_issued_nonces, the one Central table the safe runner applied (0025).
-- 2. The other objects came from operator-only migrations. To restore them, an operator re-applies, in order,
--    0018_central_sso_company_links.sql, 0019_central_sso_pending_logins.sql and 0029_central_login_links.sql.
--    0018 and 0029 need the full users and user_company_memberships tables, so they are not run here.
-- 3. The app code that used these tables was removed in the same change set; restoring the tables alone does not
--    bring Central sign-in back.
BEGIN;
CREATE TABLE IF NOT EXISTS central_link_issued_nonces (
 nonce text PRIMARY KEY CHECK (length(nonce) BETWEEN 22 AND 128),
 expires_at_seconds bigint NOT NULL CHECK (expires_at_seconds > 0)
);
CREATE INDEX IF NOT EXISTS central_link_issued_nonces_expiry_idx
 ON central_link_issued_nonces (expires_at_seconds);
REVOKE ALL ON central_link_issued_nonces FROM PUBLIC;
COMMIT;
