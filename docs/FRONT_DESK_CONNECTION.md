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
# optional
TZFD_AI_MODEL=gpt-4o-mini
TZFD_FEATURE_ENDPOINT=https://superchargedat.work/api/tzfd/v1/ai
TZFD_PAIRING_ENDPOINT=https://superchargedat.work/api/tzfd/pair
```

The plugin accepts a feature endpoint only on `superchargedat.work` unless the site adds the host with
the `tzfd_ai_feature_hosts` filter.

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
// wp-config.php (values from the create-connection answer)
define( 'TZSEM_CENTRAL_SITE_SECRET', '<site secret>' );
define( 'TZSEM_AI_PAIRING_ENDPOINT', 'https://superchargedat.work/api/tzfd/pair' );
```

To let the answer box use the hosted answer when the local FAQ has none, add to a small must-use plugin:

```php
add_filter( 'tzfd_ai_fallback_enabled', '__return_true' );
```

Note: Front Desk keeps a pairing for one hour unless its own fix (stored pairing valid for a year) is merged.
