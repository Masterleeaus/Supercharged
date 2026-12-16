# ARCHIVED — Central/Logto login and legacy Front Desk pairing design

> **Do not follow or deploy this design.** It describes the retired Central/Logto identity architecture and legacy endpoint flow. It is retained only for historical migration and security review.
>
> **Current decision (14 December 2026):** Supercharged is the only Titan Zero business application. Public website: https://titanzero.io. Registration, login and workspace: https://titanzero.pro. Supercharged owns native identity, company membership, permissions, entitlements and its migration registry. Central/Logto are not target runtime, build, deployment or auth dependencies. Front Desk remains the single WordPress plugin; standalone Free local booking remains independent and connected mode uses Supercharged's signed tenant-bound contract.
>
> Current implementation owners: [#471 native auth](https://github.com/Masterleeaus/Supercharged/issues/471), [#477 Front Desk integration](https://github.com/Masterleeaus/Supercharged/issues/477), [#632 Central/Logto retirement](https://github.com/Masterleeaus/Supercharged/issues/632), and [#615 master roadmap](https://github.com/Masterleeaus/Supercharged/issues/615).

---

# Central login and the Front Desk connection

This covers two things Supercharged now does:

1. **Sign in with Titan Central.** Central's Logto is the identity provider. Supercharged runs the OIDC
   code flow with PKCE, asks Central whether the user may open a session for the company, and then
   signs in the linked local user.
2. **Front Desk (WordPress plugin) connection.** Supercharged hosts the two endpoints the plugin calls:
   pairing (`central-pairing/1`) and AI answers (`tzfd-ai/1`).

Background on the earlier SSO pieces is in `CENTRAL_SUPERCHARGED_SSO.md`. The step-by-step setup, with every Logto, server and WordPress value, is [README_CENTRAL_LOGIN.md](../README_CENTRAL_LOGIN.md) at the repository root.

## 1. Sign in with Titan Central

### How it works

- `GET /auth/titan/desk/start` sends the browser to Logto with `scope=openid profile email` and
  `resource=<TITAN_OIDC_RESOURCE>` (falls back to `TITAN_DESK_AUDIENCE` when unset). These are Central's product paths for Supercharged (legacy app id `desk`).
  `/api/auth/central/start` and `/api/auth/central/callback` still work as aliases.
- `GET /auth/titan/desk/callback` checks state, PKCE, nonce and the ID token (audience = the Logto client id).
- The company is taken from `CENTRAL_COMPANY_CLAIM` when that is set. Otherwise it is the one company where
  this Central identity has a verified link. More than one company is refused for now.
- Supercharged then calls Central: `GET {CENTRAL_API_BASE_URL}/v1/access/check?organisation_id=<company>&application=desk&action=session:open`
  with the user's access token. Only `allowed: true` continues. The access token is used once and never stored.
- The linked, active local user gets a normal Supercharged session (refresh cookie). The login page finishes
  it on `/login?central=done`. Failures land on `/login?central_error=<code>` with a plain message.
- `GET /auth/titan/desk/logout` ends the local session and sends the browser to Logto's end-session page.

### Linking an existing user

A signed-in user opens **Settings > Profile > Connect Titan Central**. That runs the same Logto sign-in in
"link mode" and records the link for that user and company. After that, "Sign in with Titan Central" works.

Central also keeps its own link. Central answers `link_missing` until its operator creates it with
`POST /v1/admin/provision` (Central's `docs/LINKING.md`). By Central's design that step stays an
operator action, but Supercharged supplies everything it needs with `scripts/central-link-request.mjs`:

1. Once, and after each key rotation: generate an Ed25519 key, set `CENTRAL_LINK_SIGNING_KEY` (PKCS8 PEM)
   and `CENTRAL_LINK_SIGNING_KID` on the Supercharged server, then send Central's operator the public part.

   [admin]
   ```
   openssl genpkey -algorithm ed25519 -out central-link.pem
   node --experimental-transform-types scripts/central-link-request.mjs public-key
   ```

   The operator adds that entry to Central's `TITAN_LINK_KEYS_FILE` and restarts Central.

2. For each user: make the provision body. The assertion in it is valid for 5 minutes and works once.

   [admin]
   ```
   node --experimental-transform-types scripts/central-link-request.mjs link \
     --subject <Logto user id> --org <Logto organisation id> \
     --user <Supercharged user id> --company <Supercharged company id> \
     --identity <Central identity uuid> --organisation <Central organisation uuid>
   ```

   The operator posts the `body` to Central's `POST /v1/admin/provision` with their operator token.

### Logto (in Central's Logto admin)

- Application type: Traditional web.
- Redirect URI: `https://<supercharged host>/auth/titan/desk/callback`
- Post sign-out redirect URI: `https://<supercharged host>/`
- API resource: `urn:titan-central:app:supercharged`, set as `TITAN_OIDC_RESOURCE`. `TITAN_DESK_AUDIENCE` is the Logto
  App ID (Central's `supercharged.env` writes both).

### Environment

```
CENTRAL_SSO_ENABLED=true
CENTRAL_OIDC_ISSUER=https://<logto host>/oidc
CENTRAL_OIDC_CLIENT_ID=<Logto app id>
CENTRAL_OIDC_CLIENT_SECRET=<Logto app secret>
CENTRAL_OIDC_REDIRECT_URI=https://<supercharged host>/auth/titan/desk/callback
TITAN_DESK_AUDIENCE=<Logto App ID>
TITAN_OIDC_RESOURCE=urn:titan-central:app:supercharged
CENTRAL_API_BASE_URL=https://<central control api host>
# optional
CENTRAL_COMPANY_CLAIM=<claim name holding the company uuid>
CENTRAL_GLOBAL_LOGOUT_URL=<https url>
```

`CENTRAL_API_BASE_URL` is required when sign-in is on: without Central's access check every sign-in fails.

### Database (operator)

Migrations 0018, 0018a and 0019 are operator-only, and so is the new **0029**. Apply them in order if they
are not applied yet, then grant as the header of `migrations/0029_central_login_links.sql` says.

## 2. Front Desk connection

### How it works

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

### Environment

```
OPENAI_API_KEY=<key>                 # without it, AI calls answer service_error
CREDENTIAL_ENCRYPTION_KEY=<base64 32 bytes>   # already used elsewhere
# optional
TZFD_AI_MODEL=gpt-4o-mini
TZFD_FEATURE_ENDPOINT=https://superchargedat.work/api/tzfd/v1/ai
TZFD_PAIRING_ENDPOINT=https://superchargedat.work/api/tzfd/pair
```

The plugin checks the feature endpoint host before saving the pairing. If the configured host is not
already trusted by the installed plugin, add the exact host with the `tzsem_ai_feature_hosts` filter before pairing.
Keep existing trusted entries and do not use wildcards. See [Front Desk connection](FRONT_DESK_CONNECTION.md).

### Database

Migration **0030** (`tzfd_site_connections`, `tzfd_request_nonces`) runs with the normal migration runner.
The company admin routes run in `withTenant()` as `desk_app`, behind the
`tzfd_site_connections_tenant_boundary` row-level security policy, so the `desk_app` role must exist
when 0030 runs (the admin routes fail closed without it). The pairing and AI endpoints look the site up
before the company is known, so they run as the app's owning login role, which RLS does not bind
(enabled, not forced).

### WordPress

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
