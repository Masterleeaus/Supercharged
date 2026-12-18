# Titan Zero identity architecture

Titan Zero owns native authentication, companies, sessions, account recovery, permissions and entitlements. External connector OAuth is separate from platform login and uses company-scoped credentials. Front Desk supports independent Free local booking and optional signed tenant-bound integration.

See [workspace architecture](UNIFIED_WORKSPACE_ARCHITECTURE.md), [Front Desk connection](FRONT_DESK_CONNECTION.md) and [tenancy](TENANCY.md).

## WordPress exact-host setup

Before entering the pairing code, check that the installed plugin trusts the HTTPS Titan Zero host you intend to use. If using an alternate staging hostname not already trusted, add the exact host with the `tzsem_ai_feature_hosts` filter before pairing. Put the issued site configuration into `wp-config.php` as described in the [connection guide](FRONT_DESK_CONNECTION.md); do not share secrets or use wildcard hosts.
