-- Rollback for 0034_connectors.sql. Removes stored connector settings, sealed credentials and state.
BEGIN;
DROP TABLE IF EXISTS connector_oauth_pending;
DROP TABLE IF EXISTS connector_state;
DROP TABLE IF EXISTS connector_credentials;
DROP TABLE IF EXISTS connector_company_settings;
COMMIT;
