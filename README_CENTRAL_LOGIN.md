# Historical setup guide — superseded 14 December 2026

> **Do not follow this guide.** It documents the retired Central/Logto sign-in flow. The approved target is Supercharged-native authentication, sessions, companies, memberships and entitlements. See [#471](https://github.com/Masterleeaus/Supercharged/issues/471) and the [master roadmap](https://github.com/Masterleeaus/Supercharged/issues/615). External provider OAuth is handled by Supercharged's connector platform; it is not user sign-in.

---

# Set up Titan Central login (Logto) and the Front Desk connection

This is the one place to start. It lists every value and step needed to:

1. sign in to SuperchargedAt.Work with Titan Central (Logto), and
2. connect the Front Desk WordPress plugin to Supercharged for AI answers.

The code is already in this repository and is off until you switch it on. Deeper notes:
[docs/CENTRAL_LOGIN_AND_FRONT_DESK.md](docs/CENTRAL_LOGIN_AND_FRONT_DESK.md) (how it works) and
[docs/CENTRAL_SUPERCHARGED_SSO.md](docs/CENTRAL_SUPERCHARGED_SSO.md) (security background).
Central's side is in Central's [docs/CONNECT_YOUR_APPS.md](https://github.com/Masterleeaus/Central/blob/main/docs/CONNECT_YOUR_APPS.md)
and [deploy/GO_LIVE.md](https://github.com/Masterleeaus/Central/blob/main/deploy/GO_LIVE.md).

Labels: **[root]** runs as root on a server. **[admin]** is you, in a browser or console.

---

## The addresses

These match Central's provisioning example. Change them if yours differ, and use the same values everywhere.

- **Logto (sign-in page):** `https://auth.titanzero.io` (issuer `https://auth.titanzero.io/oidc`)
- **Central (access checks, admin API):** `https://titanzero.pro`
- **Supercharged (this app):** `https://app.superchargedat.work`
- **Supercharged callback:** `https://app.superchargedat.work/auth/titan/desk/callback`
- **Supercharged after sign-out:** `https://app.superchargedat.work/`
- **Logto API resource for Supercharged users:** `urn:titan-central:app:supercharged`
- **Logto API resource for Supercharged service calls:** `urn:titan-central:product:supercharged`

`desk` is Supercharged's stored app ID in Central and Logto. Do not rename it.

---

## Step 1 [root, Central server]: create the Logto apps

Central's provisioning tool creates everything in Logto for you: the Supercharged sign-in app (Traditional web),
its callback and sign-out addresses, both API resources and the service key. It then writes Supercharged's settings
to `/etc/titan-central/logto/supercharged.env`. Make sure the `supercharged` origin in
`/etc/titan-central/logto-provision.json` is `https://app.superchargedat.work`, then follow Central's
[deploy/GO_LIVE.md](https://github.com/Masterleeaus/Central/blob/main/deploy/GO_LIVE.md) steps 2 to 4. Step 4 is:

```sh
APP=/opt/titan-central/current
cd "$APP"
node tools/logto-provision/cli.mjs --config /etc/titan-central/logto-provision.json --env-file /etc/titan-central/central.env --apply --out-dir /etc/titan-central/logto
node tools/logto-provision/merge-env.mjs /etc/titan-central/central.env /etc/titan-central/logto/central.env
node tools/logto-provision/cli.mjs --config /etc/titan-central/logto-provision.json --env-file /etc/titan-central/central.env --check
scp /etc/titan-central/logto/supercharged.env root@SUPERCHARGED_SERVER:/root/central-login.env
```

Replace `SUPERCHARGED_SERVER` with the Supercharged server's address. Never paste the file into chat, email or Git.

**Doing it by hand instead [admin, Logto console]:**

1. Create an API resource with identifier `urn:titan-central:app:supercharged`.
2. Create an application of type **Traditional web** named SuperchargedAt.Work.
3. Redirect URI: `https://app.superchargedat.work/auth/titan/desk/callback`.
4. Post sign-out redirect URI: `https://app.superchargedat.work/`.
5. Note the App ID and App secret.
6. Optional, for server-to-server calls: create a machine-to-machine app with access to
   `urn:titan-central:product:supercharged`.

---

## Step 2 [root, Supercharged server]: settings

Supercharged reads its settings from `.env` in the app folder (`/var/www/agentlabs` in
[INSTALLATION.md](INSTALLATION.md)). Add the lines from `/root/central-login.env` to that `.env`. If you made the Logto
app by hand, write them yourself. This is the full list:

```sh
# Titan Central sign-in. Leave false until the test in step 6 passes.
CENTRAL_SSO_ENABLED=false
CENTRAL_OIDC_ISSUER=https://auth.titanzero.io/oidc
CENTRAL_OIDC_CLIENT_ID=<Logto App ID>
CENTRAL_OIDC_CLIENT_SECRET=<Logto App secret>
CENTRAL_OIDC_REDIRECT_URI=https://app.superchargedat.work/auth/titan/desk/callback
# Logto sends this ID as the ID token audience, so it is the same as the App ID.
TITAN_DESK_AUDIENCE=<Logto App ID>
# The API resource asked for at sign-in. It makes the access token one Central accepts.
TITAN_OIDC_RESOURCE=urn:titan-central:app:supercharged
CENTRAL_API_BASE_URL=https://titanzero.pro
# Optional
CENTRAL_SERVICE_CLIENT_ID=<machine-to-machine App ID>
CENTRAL_SERVICE_CLIENT_SECRET=<machine-to-machine App secret>
CENTRAL_GLOBAL_LOGOUT_URL=
CENTRAL_COMPANY_CLAIM=

# Front Desk connection
OPENAI_API_KEY=<OpenAI key>
CREDENTIAL_ENCRYPTION_KEY=<already set; 32 random bytes, base64>
TZFD_FEATURE_ENDPOINT=https://app.superchargedat.work/api/tzfd/v1/ai
TZFD_AI_MODEL=gpt-4o-mini

# Linking accounts in Central (step 4). Fill in during step 4.
CENTRAL_LINK_SIGNING_KEY=
CENTRAL_LINK_SIGNING_KID=
```

What each one does:

- **CENTRAL_SSO_ENABLED:** switches the "Sign in with Titan Central" button on. Must be exactly `true` to turn it on.
- **CENTRAL_OIDC_ISSUER:** the Logto address with `/oidc` on the end.
- **CENTRAL_OIDC_CLIENT_ID / CENTRAL_OIDC_CLIENT_SECRET:** the Logto app's ID and secret.
- **CENTRAL_OIDC_REDIRECT_URI:** must match the Logto redirect URI exactly.
- **TITAN_DESK_AUDIENCE:** in Logto this is the App ID. Central's settings file already sets it that way.
- **TITAN_OIDC_RESOURCE:** the Logto API resource Supercharged asks for. `CENTRAL_OIDC_RESOURCE` does the same and wins
  if both are set. If neither is set, Supercharged sends `TITAN_DESK_AUDIENCE`. It refuses to start sign-in if the
  resource equals the App ID, because Central would then refuse every sign-in.
- **CENTRAL_API_BASE_URL:** Central's address. Every sign-in asks Central
  `GET /v1/access/check?application=desk&action=session:open` first.
- **CENTRAL_SERVICE_*:** optional machine key for server-to-server calls to Central.
- **CENTRAL_COMPANY_CLAIM:** leave empty. The company comes from the person's linked account.
- **OPENAI_API_KEY:** used for Front Desk answers. Without it, Front Desk falls back to its own local answers.
- **TZFD_FEATURE_ENDPOINT:** the address WordPress sites call for AI answers. The pairing address is worked out from it
  (`/api/tzfd/pair` on the same host).

Restart Supercharged after any change (`pm2 restart all`, or however you run it).

---

## Step 3 [root, Supercharged server]: database

Back up first. Then this runs the normal migrations (including 0018a, which makes the `desk_app` role, and 0030 for Front
Desk) and applies the three sign-in migrations that are run by hand on purpose: 0018, 0019 and 0029.

```sh
cd /var/www/agentlabs
set -a; . ./.env; set +a
pg_dump --format=custom --file="/root/supercharged-$(date +%Y%m%d%H%M).dump" "$DATABASE_URL"
npm run db:migrate
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f migrations/0018_central_sso_company_links.sql \
  -f migrations/0019_central_sso_pending_logins.sql \
  -f migrations/0029_central_login_links.sql \
  -c "GRANT EXECUTE ON FUNCTION app_central_desk_resolve_link(text,text,uuid) TO desk_app;" \
  -c "GRANT EXECUTE ON FUNCTION app_central_desk_create_link(text,text,uuid,text) TO desk_app;" \
  -c "GRANT desk_app TO CURRENT_USER;"
```

The last line lets the app's database login switch to `desk_app`, which keeps each company's data separate
([docs/TENANCY.md](docs/TENANCY.md)). It does nothing if already granted. If it says the role lacks permission, run
`sudo -u postgres psql -d <database> -c "GRANT desk_app TO <app login role>;"` instead. If the app logs in to the database with a
different role than the one in `DATABASE_URL`, run the grants in the header of `migrations/0029_central_login_links.sql`
for that role too.

---

## Step 4: link each person's Central account to their Supercharged account

Central lets a person into Supercharged only when **both** sides have a link. Do Central's side first.

### 4a. Once: give Central Supercharged's signing key

[root, Supercharged server]: make the key and print its public part.

```sh
cd /var/www/agentlabs
openssl genpkey -algorithm ed25519 -out /root/central-link.pem
chmod 600 /root/central-link.pem
echo "CENTRAL_LINK_SIGNING_KEY=\"$(awk '{printf "%s\\n", $0}' /root/central-link.pem)\"" >> .env
echo "CENTRAL_LINK_SIGNING_KID=supercharged-link-$(date +%Y%m)" >> .env
set -a; . ./.env; set +a
node --experimental-transform-types scripts/central-link-request.mjs public-key
```

Delete the two empty `CENTRAL_LINK_SIGNING_*=` lines from step 2 if you added them, so only the new ones remain.
Send the printed public key to Central's operator. The operator adds it to Central's `TITAN_LINK_KEYS_FILE` and
restarts Central ([Central docs/LINKING.md](https://github.com/Masterleeaus/Central/blob/main/docs/LINKING.md)).
The printed text holds no secret.

### 4b. For each person: Central's link

[root, Supercharged server]: make the request. It is valid for 5 minutes and works once.

```sh
cd /var/www/agentlabs
set -a; . ./.env; set +a
node --experimental-transform-types scripts/central-link-request.mjs link \
  --subject <Logto user ID> --org <Logto organisation ID> \
  --user <Supercharged user ID> --company <Supercharged company ID> \
  --identity <Central identity UUID> --organisation <Central organisation UUID> > /root/link-request.json
```

Where the IDs are:

- **Logto user ID and organisation ID:** Logto console, under Users and Organizations.
- **Supercharged user ID and company ID:** the `users` table (`id` and `company_id`).
- **Central identity and organisation UUIDs:** Central's operator console or database.

Central's operator then sends the `body` part of `/root/link-request.json` to Central with their operator token:

```sh
jq .body /root/link-request.json | curl -sS -X POST https://titanzero.pro/v1/admin/provision \
  -H "Authorization: Bearer $OPERATOR_TOKEN" -H "Content-Type: application/json" --data-binary @-
```

By Central's design only an operator can create this link. Supercharged cannot create it by itself.

### 4c. For each person: Supercharged's link [admin]

The person signs in to Supercharged with their password, opens **Settings > Profile > Connect Titan Central**, and
signs in to Logto once. From then on, **Sign in with Titan Central** works for them.

---

## Step 5: connect a WordPress site (Front Desk)

1. [admin] In Supercharged, open **Settings > Front Desk** (admins only) and add the site with a label.
2. [admin] Copy the two `wp-config.php` lines and the pairing code it shows. They are shown once. The code lasts 24 hours.
   **New pairing code** makes a fresh one later.
3. [root, WordPress server] Paste the two lines into `wp-config.php`, above "That's all, stop editing":

   ```php
   define( 'TZSEM_CENTRAL_SITE_SECRET', '<site secret from Supercharged>' );
   define( 'TZSEM_AI_PAIRING_ENDPOINT', 'https://app.superchargedat.work/api/tzfd/pair' );
   ```

4. [root, WordPress server] The plugin only trusts `superchargedat.work` exactly. Because Supercharged runs on
   `app.superchargedat.work`, add a small must-use plugin. The second filter lets the answer box use Supercharged when
   the site's own FAQ has no answer:

   ```sh
   mkdir -p /path/to/wordpress/wp-content/mu-plugins
   cat > /path/to/wordpress/wp-content/mu-plugins/tzfd-supercharged.php <<'PHP'
   <?php
   add_filter( 'tzfd_ai_feature_hosts', function ( $hosts ) { $hosts[] = 'app.superchargedat.work'; return $hosts; } );
   add_filter( 'tzfd_ai_fallback_enabled', '__return_true' );
   PHP
   ```

5. [admin] In WordPress, open **Front Desk > AI Services**, enter the pairing code and tap **Connect**. It shows
   connected, the company and the expiry (one year).

**Disconnect** in Supercharged cuts the site off straight away.

Central has its own pairing route too (`TITAN_FRONT_DESK_PAIRING_ENABLED`). It is not needed here and stays off.

---

## Step 6: test, then switch on

1. [root] Set `CENTRAL_SSO_ENABLED=true` in `.env` and restart Supercharged.
2. [admin] Open `https://app.superchargedat.work/login`. Tap **Sign in with Titan Central**, sign in, and check that you
   land in the right company.
3. [admin] Sign out, and check that Logto's sign-out page shows and you come back to Supercharged.
4. [admin] Ask a question on the WordPress site's answer box that its FAQ does not cover, and check you get an answer.

To switch sign-in off again, set `CENTRAL_SSO_ENABLED=false` and restart. Password login is never affected.

---

## If something goes wrong

After a failed sign-in, the login page shows a message and the address ends in `?central_error=`:

- **not_linked:** the person has no Supercharged link yet. Do step 4c.
- **access_denied:** Central said no. Usually Central's link is missing (step 4b), or the company has no Supercharged
  access in Central.
- **choose_company:** the person is linked to more than one company. For now they sign in with their password.
  Picking from Central's company list is still to come (Central #186).
- **expired:** the sign-in took too long or was opened twice. Try again.
- **cancelled:** the person cancelled at Logto, or Logto refused. Check the redirect URI matches exactly.
- **failed:** anything else. The server log has the exact reason code.

Other things to check:

- **The button does not show:** `CENTRAL_SSO_ENABLED` is not exactly `true`, or a setting is missing. The server log
  names the setting at start-up.
- **Every sign-in ends in access_denied:** `TITAN_OIDC_RESOURCE` is missing or wrong, so Central gets a token it does not
  accept.
- **Front Desk pairing fails after you tap Connect:** check the two `wp-config.php` lines, and that the
  `tzfd_ai_feature_hosts` filter in step 5.4 is in place.
- **Front Desk answers come from the local FAQ only:** `OPENAI_API_KEY` is not set, or the fallback filter is missing.

---

## Where the code is

- Sign-in: `server/infrastructure/central-sso/` (settings in `config.ts`, the flow in `oidc-flow.ts`, Central's
  access check in `access-check.ts`).
- Link request script: `scripts/central-link-request.mjs`.
- Front Desk: `server/infrastructure/front-desk/` and `server/routes/core/front-desk-routes.ts` (`/api/tzfd/pair`,
  `/api/tzfd/v1/ai`, `/api/front-desk/connections`).
- Screens: `client/src/pages/LoginPage.tsx` and `client/src/components/settings/FrontDeskConnections.tsx`.
- Database: `migrations/0018`, `0018a`, `0019`, `0029` and `0030`.
