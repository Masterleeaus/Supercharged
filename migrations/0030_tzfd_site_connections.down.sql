-- ============================================================
-- DOWN for migrations/0030_tzfd_site_connections.sql.
-- DATA LOSS: every connected WordPress site stops working with Supercharged and must be
-- connected again with a new secret and pairing code. Verified backup first.
-- ============================================================
BEGIN;
DROP POLICY IF EXISTS tzfd_site_connections_tenant_boundary ON tzfd_site_connections;
DROP TABLE IF EXISTS tzfd_request_nonces;
DROP TABLE IF EXISTS tzfd_site_connections;
COMMIT;
