# Deploy procedure (deploy.sh)

Status: current procedure for issue #702 and release readiness #473. It describes what `deploy.sh` does today. It is not evidence that a host, staging environment or production deploy has been verified. Owner GO is required before any production action.

Read first: [MVP scope](MVP_SCOPE.md), [deployment architecture](INTERSERVER-DEPLOYMENT.md), [staging runbook](MVP_STAGING_ACCEPTANCE.md), [rollback notes](MIGRATION_ROLLBACK.md), [backup plan](BACKUP_PLAN.md).

## Prerequisites

- Node 22.13 or newer (major 22). `deploy.sh` refuses other versions.
- `package-lock.json` present and matching `package.json`. `deploy.sh` uses `npm ci`, never `npm install`.
- PM2 installed. The app process name is `agentlabs`, listening on port 5000 (`start-production.sh` sets this).
- PostgreSQL client tools: `pg_dump` and `pg_restore`. Missing tools stop the deploy before any change.
- `DATABASE_URL` in the environment, or in `.env` in the app folder. Confirm it points at the intended database, not a shared or production one by accident.
- Settings from [.env.example](../.env.example). At minimum `JWT_SECRET`, `CREDENTIAL_ENCRYPTION_KEY` and `TZFD_FEATURE_ENDPOINT` (set to the `titanzero.pro` address; see the template comment).

## Steps

Run from the app folder after the reviewed revision is in place. `deploy.sh` does not fetch code. Check the commit SHA first (`git checkout <reviewed SHA>`).

| # | Step | If it fails |
|---|------|-------------|
| 1 | Check Node 22.13+ and that `package-lock.json` exists | Stops. Nothing changed. |
| 2 | `npm ci` (locked packages only) | Stops. If the message says package files are out of sync, fix the lockfile in a PR. Do not run `npm install` on the server. |
| 3 | `npm run build` and `node scripts/build-plugin-backend.js` | Stops before the database is touched. Running app unchanged. |
| 4 | Resolve `DATABASE_URL` | Stops with "DATABASE_URL is not set". |
| 5 | Check PM2: exactly one `agentlabs` registration, or none | Stops if the state is unclear or duplicated. Inspect PM2 first. |
| 6 | Check `pg_dump` and `pg_restore` exist | Stops. Install PostgreSQL client tools. |
| 7 | `pg_dump --format=custom` into `$DEPLOY_BACKUP_DIR` (default `~/supercharged-backups`, mode 0700 directory, 0600 files), then `pg_restore --list` and a full decode to `/dev/null` | Stops. A failed or interrupted backup is removed and never published as a restore point. |
| 8 | `npm run db:migrate` (`scripts/run-safe-migration.mjs`, ordered and idempotent) | Stops and does **not** restart. Earlier migrations may have committed. Keep the backup, check database and old-app compatibility, then follow the recovery steps below. |
| 9 | PM2: restart `agentlabs` (or start it if none is registered) | Stops. No second start is attempted. Inspect PM2. |

On success the script prints the backup path. Note it in the release record.

## What each stop message means

- "Node 22.13+ is required": wrong runtime. Set `NODE_BIN` for `start-production.sh` or fix the PATH.
- "npm ci failed": lockfile and `package.json` disagree, or the install failed. Nothing has migrated.
- "DATABASE_URL is not set": no database target. Nothing has migrated.
- "cannot verify a unique PM2 application registration": PM2 state is ambiguous. Do not start another process by hand until one is confirmed.
- "a migration failed": the app keeps running the old code. Do not retry blindly. See recovery.
- "PM2 restart failed": migrations succeeded but the app did not restart. Inspect PM2 and the health check. Do not start a second copy.

## Backup location and restore

- Backups are written to `$DEPLOY_BACKUP_DIR` (default `~/supercharged-backups`). The daily off-host backup in [BACKUP_PLAN.md](BACKUP_PLAN.md) still applies; the pre-deploy dump is only a local restore point for this deploy.
- A decoded archive is not a restore rehearsal. Rehearse a restore into an isolated database before relying on it.
- To undo the database to the pre-deploy point, restore the dump as described in [DEPLOY_PACK.md](DEPLOY_PACK.md) (`pg_restore --clean --if-exists --no-owner`). This replaces everything written since the dump.
- Single-migration undo uses the down files. Their floor is tracked in [MIGRATION_ROLLBACK.md](MIGRATION_ROLLBACK.md) (#700).
- Do not deploy an older revision just to roll back. Later migrations can change grants and invariants. Follow the reviewed recovery plan.

## Staging first

Per [INTERSERVER-DEPLOYMENT.md](INTERSERVER-DEPLOYMENT.md): run this procedure on isolated staging first, with its own database and PM2 process. Then run the staging acceptance matrix in [MVP_STAGING_ACCEPTANCE.md](MVP_STAGING_ACCEPTANCE.md). Production needs the owner's GO.

## Not covered here

- Which server account, app folder and code-sync method are used on the host. These are still to be confirmed (see the hosting inventory in INTERSERVER-DEPLOYMENT.md).
- Restore rehearsal results and health-check URL evidence.
- Log locations and monitoring.
