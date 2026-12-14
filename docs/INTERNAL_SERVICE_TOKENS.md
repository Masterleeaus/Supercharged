# Internal service tokens (#194)

How one Supercharged service proves who it is to another. For example, a background worker
calling the app, a module calling another module over HTTP, or the Front Desk connected service.
Central is not part of this and never will be. Provider sign-in (Google, Xero and the rest) is a
separate thing, handled per company by #476.

Code:

- `server/infrastructure/service-auth/service-token.ts` issues and checks tokens.
- `server/infrastructure/service-auth/require-service-token.ts` is the route guard.
- Tests: `tests/infrastructure/service-token.test.mjs`.

Nothing is wired to a route yet. Each route that takes internal calls adds the guard when it is
built, with its own scope and a policy entry. That entry is reviewed like a permission change.

## The token

- Format: `st1.<payload>.<signature>`, sent in the `X-Titan-Service-Token` header.
- A user's sign-in token is never accepted in that header, and a service token is never accepted
  as a sign-in. The two use different headers and formats.
- Signed with HMAC-SHA256. A purpose label is mixed in, so the signature cannot be reused by any
  other signing scheme in the app.
- The payload holds:
  - the issuing service;
  - one audience (the service being called);
  - the scopes;
  - the company;
  - optionally the user the call acts for;
  - issued-at and expiry times;
  - a random token id.
- Lifetime is 60 seconds by default and 5 minutes at most. Clocks may differ by 30 seconds.

## What the receiver checks

The checks run in this order, and the first failure decides:

1. The shape is right, and the signing key is known and not revoked.
2. The signature matches. Nothing else in the payload is used before this.
3. The claims are well formed. Unknown fields are refused.
4. The audience is this service.
5. The verifier clock and signed timestamps must be positive, safe integer Unix seconds with room for lifetime/skew arithmetic. Invalid clocks fail closed before replay state changes. The token is not from the future, has not expired, and lives 5 minutes or less.
6. The policy still grants every scope in the token to that issuer for this audience.
7. The token has the scope the route needs.
8. The token id has not been used before. It is recorded only after checks 1 to 7 pass, so a
   forged token cannot use up a real one.

Then the guard:

- takes the company from the token only;
- refuses with 403 if the request names a different company in a header, the query or the body;
- when the token names a user, checks that the user is still a member of that company right now;
- writes a receipt for every outcome (reason, issuer, audience, company, token id), never the
  token or a key.

Every token fault gets the same 401 answer, `service_token_invalid`, so a caller cannot tell which
check failed. The reason is in the receipt.

## Least privilege

The policy is a list in code: `{ issuer: { audience: [scopes] } }`. Anything not listed is refused.

- Issuing refuses a scope the issuer is not granted, so a service cannot ask for more than it has.
- Taking a grant out of the policy stops live tokens at once, without waiting for them to expire.

## Settings

Secrets live in the secret store, never in the repository or `.env.example`.

- `SERVICE_TOKEN_KEYS`: `kid=hex,kid=hex`. The first key signs and every key verifies. Each key is
  at least 32 random bytes (64 hex characters). Make one with `openssl rand -hex 32`. With no keys
  set, internal calls stay off and the guard answers 503.
- `SERVICE_TOKEN_REVOKED_KIDS`: `kid,kid`. Tokens signed with these keys are refused at once. The
  app will not start if the signing key is in this list.

### Rotating a key

1. Add the new key to the end of `SERVICE_TOKEN_KEYS` on every service and deploy.
2. Move it to the front, so it signs, and deploy.
3. After 5 minutes, take the old key out.

### A key that may have leaked

1. Add a new key at the front and the old key id to `SERVICE_TOKEN_REVOKED_KIDS`, then deploy.
2. Remove the old key once every service has the change.

## Known limits

- **Replay records are in memory, one per app process.** With more than one app instance, a token
  could be replayed against a second instance within its lifetime. That is 60 seconds by default.
  A shared store is needed before running several instances: a Postgres table keyed by token id,
  with its expiry, or the existing Redis. A table needs a migration, so it is handed to whoever
  owns migrations at the time.
- **The older signing schemes stay as they are for now.** These are the Front Desk plugin contract
  (`docs/FRONT_DESK_CONNECTION.md`), the Desk and Field local link, the workforce runtime adapter
  and the signed-events envelope. Each is already checked and tested, and each has its own
  external caller. Moving them onto this token is a separate change per caller.
- No staging run has been recorded yet. That is still needed before #194 is closed.
