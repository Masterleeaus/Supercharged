# Two-step login: policy, recovery and break-glass

Issue #471 phase 4, PR #638. Code: `server/routes/two-step.ts` (rules), `server/routes/two-step-flow.ts`
(every decision the routes make), `server/routes/two-step-store.ts` (SQL), `server/routes/two-step-routes.ts`
(thin HTTP wrappers), migration `0042_user_two_step.sql`.

## Who needs it

- **Ordinary users**: optional. They turn it on under their account settings. Once it is on, they are asked
  for a code at every sign-in.
- **Platform admins** (`users.role = 'admin'`): required. After a correct password an admin gets no session
  until they enter a code, or, the first time, finish setting up an authenticator app.

## What happens at sign-in

1. The password is checked as before (rate limits, lock-out and suspension unchanged).
2. A user who needs no second step gets a session at once.
3. Otherwise the response carries `twoStepRequired: true`, a `mode` (`verify` or `enrol`) and a challenge
   token. It carries no access or refresh token. The challenge token is stored only as a hash, lasts
   5 minutes, allows 5 tries and works once.
4. `POST /api/auth/two-step/verify` takes the challenge token and a 6-digit authenticator code or a backup
   code. `POST /api/auth/two-step/enrol/start` and `/enrol/finish` set up the app for an admin who has none.
5. Just before the session is issued the user is read again. A user who was suspended or removed after the
   password step gets no session.

Authenticator codes are accepted for the current 30-second step or one either side, and never for a step at
or before the last one used, so one code cannot sign in twice.

## Refresh

`POST /api/auth/refresh` asks the same policy. An admin who has not finished two-step cannot refresh into a
new access token: the refresh token is revoked and the response is 401 `TWO_STEP_REQUIRED`. Access tokens
last 15 minutes, so when this ships, an admin session made before two-step existed ends within 15 minutes
and the admin signs in again and enrols. Ordinary users are not affected.

## Backup codes

Ten single-use codes are shown once, when two-step is turned on, and again only when the user asks for a new
set (which needs a current authenticator code and cancels the old set). Only SHA-256 hashes are stored. The
status endpoint reports how many are left, never the codes. Each use is written to the audit log
(`user.two_step_backup_code_used`).

## The encryption key

Authenticator secrets are encrypted with `CREDENTIAL_ENCRYPTION_KEY` (the same key as other stored
credentials, `server/utils/credential-crypto.ts`).

- **Key missing at sign-in, admin without two-step**: sign-in **fails closed**. The response is 403
  `TWO_STEP_UNAVAILABLE`, an error is logged and `user.two_step_admin_closed` is written to the audit log.
- **Key missing or changed, user with two-step on**: authenticator codes cannot be checked. The response is
  503 `TWO_STEP_CODES_UNAVAILABLE` ("use a backup code") and an error is logged. **Backup codes still work**,
  because they are hashes and need no key.
- **Ordinary users without two-step** sign in as normal whether or not the key is set.

Rotating the key without re-encrypting `user_two_step.secret_encrypted` breaks every authenticator app. Plan
a rotation as: users sign in with backup codes, or an operator resets them (below) so they enrol again.

## Break-glass for admins

If the key is lost and no admin can sign in, set

```
TWO_STEP_ADMIN_BREAK_GLASS_UNTIL=2026-12-15T09:00:00Z
```

to an ISO time **in the future and at most 24 hours ahead**. Until that time, an admin who has no working
two-step **and** the key is missing is let in with a password alone. Each such sign-in writes
`user.two_step_break_glass` to the audit log with the user's id, and a warning to the server log. A value in the past, more than
24 hours ahead, or not a valid time is ignored.

Break-glass does nothing while the key is present: admins then have to enrol as normal. It does not skip the
code for an admin who already has two-step on. Remove the setting as soon as the key is back.

## Resetting one user's two-step (lost phone, no backup codes)

An operator with database access, after checking the person's identity by another route:

```sql
BEGIN;
DELETE FROM two_step_challenges         WHERE user_id = '<user id>';
DELETE FROM user_two_step_backup_codes  WHERE user_id = '<user id>';
DELETE FROM user_two_step               WHERE user_id = '<user id>';
COMMIT;
```

An ordinary user then signs in with a password alone and can turn two-step on again. An admin is asked to
enrol at their next sign-in. Note the reset in your own records; this path is not written to the audit log.

## Turning it off

A user can turn two-step off with their password and a current code or backup code. Turning it off is
refused for platform admins.
