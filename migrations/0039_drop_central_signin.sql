-- ============================================================
-- Migration 0039: archive, then drop, the Titan Central sign-in tables (issue #471, removal plan in #620, step 4).
--
-- Central sign-in was removed from the app. Supercharged's own email and password login is the only login.
-- This removes what 0018, 0019, 0025 and 0029 created for it:
--   tables    desk_central_identity_links, central_sso_pending_logins, central_link_issued_nonces
--   functions app_central_desk_resolve_link, app_central_desk_find_link_companies, app_central_desk_create_link
--
-- 0018, 0019 and 0029 were operator-only, so some databases never had those objects. Every drop is IF EXISTS.
--
-- Order, all in one transaction (any failure rolls back everything, so nothing is lost):
--   1. Safety stop: if any verified Central link is still on record, stop before touching anything.
--   2. Archive: copy every row of every Central table that exists into central_signin_archive (one JSON row per
--      source row) and record the count found and the count copied in central_signin_archive_runs.
--   3. Reconcile: for each table, the rows found, the rows copied and the archive rows written in this run must
--      all match, or the migration stops.
--   4. Drop the functions and tables.
--
-- desk_central_identity_links has FORCE ROW LEVEL SECURITY with a policy for desk_app only, which would hide
-- every row from the migration role and make steps 1 and 2 see nothing. FORCE is switched off first, inside this
-- transaction, so the table owner sees every row. The table is dropped at the end of the same transaction.
--
-- The archive tables are kept. They hold historical identity data only, have no tenant column, and no app code
-- reads them. They are closed to every role except the table owner (the migration role):
--   - REVOKE ALL from PUBLIC and from desk_app by name;
--   - REVOKE ALL from any other role holding a grant (for example one handed out by ALTER DEFAULT PRIVILEGES),
--     on the tables and on the archive's id sequence;
--   - row level security switched on with no policy, so a role that is granted access later still reads no rows.
--     The owner is not affected (no FORCE), so the down file can still restore from the archive.
-- Who may read the archive, and when it is deleted: docs/CENTRAL_SIGNIN_ARCHIVE.md.
--
-- ROLLBACK (run by hand only if this migration must be undone): see 0039_drop_central_signin.down.sql, which
-- restores the archived rows.
-- ============================================================
BEGIN;

DO $noforce$
BEGIN
 IF to_regclass('desk_central_identity_links') IS NOT NULL THEN
  EXECUTE 'ALTER TABLE desk_central_identity_links NO FORCE ROW LEVEL SECURITY';
 END IF;
END $noforce$;

DO $guard$
DECLARE
 linked bigint;
BEGIN
 IF to_regclass('desk_central_identity_links') IS NOT NULL THEN
  EXECUTE 'SELECT count(*) FROM desk_central_identity_links WHERE status = ''verified''' INTO linked;
  IF linked > 0 THEN
   RAISE EXCEPTION 'Migration 0039 stopped: % verified Central link(s) are still on record. Review them before dropping Central sign-in.', linked;
  END IF;
 END IF;
END $guard$;

CREATE TABLE IF NOT EXISTS central_signin_archive (
 id bigserial PRIMARY KEY,
 source_table text NOT NULL CHECK (source_table IN ('desk_central_identity_links','central_sso_pending_logins','central_link_issued_nonces')),
 row_data jsonb NOT NULL,
 archived_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS central_signin_archive_source_idx ON central_signin_archive (source_table, archived_at);
REVOKE ALL ON central_signin_archive FROM PUBLIC;

CREATE TABLE IF NOT EXISTS central_signin_archive_runs (
 source_table text NOT NULL,
 rows_found bigint NOT NULL CHECK (rows_found >= 0),
 rows_archived bigint NOT NULL CHECK (rows_archived >= 0),
 archived_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (source_table, archived_at),
 CHECK (rows_found = rows_archived)
);
REVOKE ALL ON central_signin_archive_runs FROM PUBLIC;

DO $lockdown$
DECLARE
 obj text;
 who text;
BEGIN
 FOREACH obj IN ARRAY ARRAY['central_signin_archive','central_signin_archive_runs','central_signin_archive_id_seq'] LOOP
  IF to_regclass(obj) IS NULL THEN
   CONTINUE;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'desk_app') THEN
   EXECUTE format('REVOKE ALL ON %s %I FROM desk_app', CASE WHEN obj LIKE '%\_seq' THEN 'SEQUENCE' ELSE 'TABLE' END, obj);
  END IF;
  FOR who IN
   SELECT DISTINCT r.rolname
     FROM pg_class c
     CROSS JOIN LATERAL aclexplode(c.relacl) a
     JOIN pg_roles r ON r.oid = a.grantee
    WHERE c.oid = to_regclass(obj) AND a.grantee <> c.relowner
  LOOP
   EXECUTE format('REVOKE ALL ON %s %I FROM %I', CASE WHEN obj LIKE '%\_seq' THEN 'SEQUENCE' ELSE 'TABLE' END, obj, who);
  END LOOP;
 END LOOP;
END $lockdown$;

ALTER TABLE central_signin_archive ENABLE ROW LEVEL SECURITY;
ALTER TABLE central_signin_archive_runs ENABLE ROW LEVEL SECURITY;

DO $archive$
DECLARE
 t text;
 found bigint;
 copied bigint;
 written bigint;
BEGIN
 FOREACH t IN ARRAY ARRAY['desk_central_identity_links','central_sso_pending_logins','central_link_issued_nonces'] LOOP
  IF to_regclass(t) IS NOT NULL THEN
   EXECUTE format('SELECT count(*) FROM %I', t) INTO found;
   EXECUTE format('INSERT INTO central_signin_archive (source_table, row_data) SELECT %L, to_jsonb(s) FROM %I s', t, t);
   GET DIAGNOSTICS copied = ROW_COUNT;
   SELECT count(*) INTO written FROM central_signin_archive WHERE source_table = t AND archived_at = now();
   IF copied <> found OR written <> found THEN
    RAISE EXCEPTION 'Migration 0039 stopped: % had % row(s), % copied, % in the archive. Nothing was dropped.', t, found, copied, written;
   END IF;
   INSERT INTO central_signin_archive_runs (source_table, rows_found, rows_archived) VALUES (t, found, copied);
   RAISE NOTICE 'Migration 0039 archived % of % row(s) from %', copied, found, t;
  END IF;
 END LOOP;
END $archive$;

DROP FUNCTION IF EXISTS app_central_desk_create_link(text, text, uuid, text);
DROP FUNCTION IF EXISTS app_central_desk_find_link_companies(text, text);
DROP FUNCTION IF EXISTS app_central_desk_resolve_link(text, text, uuid);

DROP TABLE IF EXISTS desk_central_identity_links;
DROP TABLE IF EXISTS central_sso_pending_logins;
DROP TABLE IF EXISTS central_link_issued_nonces;

COMMIT;
