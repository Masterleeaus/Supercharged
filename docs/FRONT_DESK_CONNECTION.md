# Front Desk connection

Supercharged hosts the endpoints the Front Desk WordPress plugin calls: pairing (`central-pairing/1`) and AI
answers (`tzfd-ai/1`). The contract names keep the word "central" because the plugin sends them; they are
names only. Titan Central sign-in was removed (#471). Supercharged's own email and password login is the only
login, and Front Desk does not need Central or Logto.

## How it works

- An admin creates a connection in Supercharged under **Settings > Front Desk** (or
  `POST /api/front-desk/connections` with `{"label": "..."}`).
  The answer holds, once only, the site secret, a single-use pairing code (valid 24 hours) and the two
  `wp-config.php` lines to paste.
- In WordPress, the site owner pastes those lines and enters the pairing code on **Front Desk > AI Services**.
  The plugin calls `POST /api/tzfd/pair`. Supercharged answers the signed eight-field assertion, which ties
  the site to the company.
- The plugin then signs each AI call to `POST /api/tzfd/v1/ai`. Supercharged checks the signature, the
  five-minute window and the nonce, and answers a signed reply.
- Built features: `faq.answer` and `faq.embed_query`. The others answer `service_error`, so the plugin
  falls back to its local behaviour.
- Other admin calls: `GET /api/front-desk/connections`, `POST /api/front-desk/connections/:id/pairing-code`
  (new code, same secret), `DELETE /api/front-desk/connections/:id` (revoke).

Secrets are stored encrypted with `CREDENTIAL_ENCRYPTION_KEY`. Pairing codes are stored only as hashes.

Every hosted AI call is metered against a monthly Free AI cap per site, per company and for the whole
service. At a cap the site gets a signed `allowance_exhausted` with a reason, and the plugin holds hosted AI
until the cap resets. See `docs/FRONT_DESK_FREE_AI_BUDGET.md`. The endpoint accepts both contract names,
`tzfd-ai/1` and the renamed plugin's `tzsem-ai/1`, and echoes the one it was sent.

## Environment

```
OPENAI_API_KEY=<key>                 # without it, AI calls answer service_error
CREDENTIAL_ENCRYPTION_KEY=<base64 32 bytes>   # already used elsewhere
# optional model
TZFD_AI_MODEL=gpt-4o-mini
# canonical target, only after the client compatibility preflight below
TZFD_FEATURE_ENDPOINT=https://titanzero.pro/api/tzfd/v1/ai
TZFD_PAIRING_ENDPOINT=https://titanzero.pro/api/tzfd/pair
```

## Canonical domain cutover preflight (#477, #615)

The sole application host is `titanzero.pro`; `titanzero.io` is the public website, not a pairing or hosted API origin. The legacy server default in `server/routes/core/front-desk-routes.ts` still advertises `superchargedat.work` unless the endpoint settings above are supplied. Do not change the default independently of the WordPress client: the plugin's pairing URL already defaults to `titanzero.pro`, but `TZSEM_AI_Pairing::feature_hosts()` currently defaults to `superchargedat.work` and `app.superchargedat.work`. The signed `feature_endpoint` returned by pairing must pass that exact-host check. Consequently a canonical server response is rejected by an unmodified older client.

Before enabling the canonical endpoints:

1. Update the plugin's default exact-host allowlist to include `titanzero.pro` or, on an administered staging site, explicitly append that host via the **`tzsem_ai_feature_hosts`** filter. Preserve the existing trusted entries until migration is verified; never allow arbitrary hosts or wildcards. The `tzfd_ai_feature_hosts` name is not the filter used by the current plugin class.
2. Configure both server URLs above together and verify HTTPS routing at `titanzero.pro`. Do not use the public marketing host. Keep the existing secret, wire contract names and site binding; do not create another tenant or booking writer.
3. Pair a disposable WordPress site using a new single-use code. Verify the signed assertion names the canonical feature endpoint, valid hosted calls work, replay and wrong-site/tenant requests fail, revocation works, and Free local booking remains usable with the hosted endpoint unavailable. Test both updated and legacy-client paths before release.
4. Record plugin and server commit IDs, the staging URL and test evidence in #477/#473. Only then change the server's legacy fallback and remove retired host compatibility when all supported clients have migrated.

For an administered staging site running the existing plugin, a temporary exact-host addition (not a substitute for releasing the compatible plugin) is:

```php
add_filter( 'tzsem_ai_feature_hosts', static function ( $hosts ) {
    if ( ! is_array( $hosts ) ) { return $hosts; }
    $hosts[] = 'titanzero.pro';
    return array_values( array_unique( $hosts ) );
} );
```

Rollback: restore the last verified pair of endpoint settings and the matching plugin allowlist, then re-pair the disposable site if its assertion was replaced. Do not disable signature, nonce or tenant verification to recover connectivity. No production deployment or canonical-host staging pass is asserted by this document.

## Database

Migrations **0030** (`tzfd_site_connections`, `tzfd_request_nonces`) and **0041** (Free AI ledger, receipts,
kill switch) run with the normal migration runner.
The company admin routes run in `withTenant()` as `desk_app`, behind the
`tzfd_site_connections_tenant_boundary` row-level security policy, so the `desk_app` role must exist
when 0030 runs (the admin routes fail closed without it). The pairing and AI endpoints look the site up
before the company is known, so they run as the app's owning login role, which RLS does not bind
(enabled, not forced).

## WordPress

```php
// wp-config.php (values from the create-connection answer after the cutover preflight)
define( 'TZSEM_CENTRAL_SITE_SECRET', '<site secret>' );
define( 'TZSEM_AI_PAIRING_ENDPOINT', 'https://titanzero.pro/api/tzfd/pair' );
```

To let the answer box use the hosted answer when the local FAQ has none, add to a small must-use plugin:

```php
add_filter( 'tzfd_ai_fallback_enabled', '__return_true' );
```

Note: Front Desk keeps a pairing for one hour unless its own fix (stored pairing valid for a year) is merged.
