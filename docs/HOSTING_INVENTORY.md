# Hosting inventory (Supercharged, titanzero.pro)

**Issue:** [#1052](https://github.com/Masterleeaus/Supercharged/issues/1052)
**Status:** Repository facts only. Nothing here was checked against a live host, DNS record, DirectAdmin account, PM2 process or database. Every field the owner must supply is marked `OWNER TO FILL`. No value was guessed.

Citations are `path:line` in this repository at base commit 871943f.

## How to read this file

- **Verified in repo:** the value is written in a file in this repo. The citation shows where. This does not prove the value is live.
- **Documented, not verified:** a doc states the value, but nothing in the repo confirms it on a host.
- **OWNER TO FILL:** only the owner or the host account can supply the value.

## 1. Public hostnames (DNS names)

| Field | Value | Status | Source |
|---|---|---|---|
| Application / login / workspace | `titanzero.pro` | Verified in repo (target). Live DNS not verified. | `docs/INTERSERVER-DEPLOYMENT.md:6`, `docs/MVP_SCOPE.md:11` |
| Public marketing site | `titanzero.io` (separate repo `Masterleeaus/Titan-zero-website`; not deployed from this repo) | Documented. Not in this repo. | `docs/INTERSERVER-DEPLOYMENT.md:5`, `docs/INTERSERVER_RELEASE_ARCHITECTURE.md:5` |
| Front Desk pairing and AI endpoints | `https://titanzero.pro/api/tzfd/pair`, `https://titanzero.pro/api/tzfd/v1/ai` | Documented in config examples. | `docs/FRONT_DESK_CONNECTION.md:39-40`, `docs/FRONT_DESK_CONNECTION.md:81` |
| App origin env values | `APP_URL`, `APP_DOMAIN`, `BASE_URL` set to `https://titanzero.pro` in the commented template | Template only (commented out). Production value not verified. | `.env.example:32-35`, `server/utils/domain.ts:19` |
| Staging hostname | OWNER TO FILL | Not in repo. | `docs/INTERSERVER-DEPLOYMENT.md:38` (says "isolated staging on the approved titanzero.pro host", no name given) |
| DNS A/AAAA/CNAME records for `titanzero.pro` | OWNER TO FILL | Not verifiable from repo. | `docs/INTERSERVER-DEPLOYMENT.md:21` |
| TLS certificate (issuer, expiry, location) | OWNER TO FILL | Not verifiable from repo. | `docs/INTERSERVER-DEPLOYMENT.md:21` |
| Legacy hostnames (do not use) | `app.superchargedat.work`, `app.syncedat.work`, `app.scheduledat.work`, `app.sortedat.work`, `app.skilledat.work`, and `auth.titanzero.io` in the old Central config example | Recorded as NOT targets. Do not deploy to them. | `docs/INTERSERVER-DEPLOYMENT.md:15`, `docs/INTERSERVER_RELEASE_ARCHITECTURE.md:16`, `docs/working/LOGTO_CENTRAL_INVENTORY.md:49` |

## 2. Hosts

| Field | Value | Status | Source |
|---|---|---|---|
| Hosting provider / account | InterServer (DirectAdmin) | Documented. Account identifier not in repo. | `docs/INTERSERVER-DEPLOYMENT.md:19`, `docs/DEPLOY_PACK.md:1` |
| Production application host (hostname or IP) | OWNER TO FILL | Not in repo. | `docs/INTERSERVER-DEPLOYMENT.md:19-21` |
| Staging application host | OWNER TO FILL | Not in repo. | `docs/INTERSERVER-DEPLOYMENT.md:38` |
| DirectAdmin domain assignment, document root | OWNER TO FILL | Not in repo. | `docs/INTERSERVER-DEPLOYMENT.md:22` |
| Unix deployment user | OWNER TO FILL | `deploy.sh` says it runs under "the deploy user" for backups, but the user name is not stated. | `docs/DEPLOY_PACK.md:20`, `deploy.sh:75` |
| App folder (release directory) | OWNER TO FILL | `deploy.sh` runs from its own folder and does not pull code. | `deploy.sh:11`, `docs/DEPLOY_PACK.md:11-12` |
| SSH host / port / key / fingerprint | OWNER TO FILL | Must not be written to the repo. | `docs/INTERSERVER-DEPLOYMENT.md:22`, `docs/INTERSERVER-DEPLOYMENT.md:28` |
| Path used by `start-production.sh` | `/home/admin/apps/desk` (hard-coded) | Verified in repo, but conflicts with the PM2 app name `agentlabs` (see section 3). Owner must confirm which path is live. | `start-production.sh:4`, `start-production.sh:19-20` |
| Node runtime | Node 22.13 or newer | Verified in repo (required by `deploy.sh`, `engines`). Installed version on host: OWNER TO FILL. | `deploy.sh:16`, `package.json:6-7`, `Dockerfile:2,22` |
| Container image (if used) | Dockerfile builds `node:22` images | Repo has a Dockerfile. No compose file or deploy workflow uses it. Owner to confirm whether it is used in production. | `Dockerfile:1-2,22`, `Dockerfile:59` |

## 3. Process managers and services

| Field | Value | Status | Source |
|---|---|---|---|
| Process manager | PM2 | Verified in repo. | `ecosystem.config.cjs:1-2`, `deploy.sh:57-73` |
| PM2 app name | `agentlabs` | Verified in repo. Name is used for restart and start. | `ecosystem.config.cjs:39`, `deploy.sh:64`, `deploy.sh:112`, `deploy.sh:117` |
| PM2 entry script | `dist/index.js` (run as `npm run start`) | Verified in repo. | `ecosystem.config.cjs:40`, `deploy.sh:117`, `package.json:13` |
| PM2 instances / mode | 1 instance, fork mode | Verified in repo. | `ecosystem.config.cjs:72-73` |
| PM2 memory limit | 75% of system RAM, minimum 1G | Verified in repo (computed at start time). | `ecosystem.config.cjs:27-32`, `ecosystem.config.cjs:58` |
| Other PM2 processes, workers, queues | OWNER TO FILL | No worker or queue process found in the files checked. Owner must confirm the full list and start/stop order. | `docs/INTERSERVER-DEPLOYMENT.md:25` |
| systemd unit / container orchestrator | None in repo | Not found in tracked files. Owner to confirm if used on the host. | `git ls-files` check (no `*.service`, no compose file) |
| Reverse proxy (nginx or DirectAdmin) | OWNER TO FILL | Only a superseded nginx template exists. It must not be applied. | `docs/proxy/desk-modes.nginx.conf:1-4`, `docs/proxy/desk-modes.nginx.conf:37-39` |

## 4. Ports

| Field | Value | Status | Source |
|---|---|---|---|
| App listen port | `PORT`, default `5000` | Verified in repo. Also set to 5000 in PM2 and start script. | `server/index.ts:607`, `ecosystem.config.cjs:44-45`, `start-production.sh:16-17`, `Dockerfile:28,57` |
| Public HTTP/HTTPS ports (proxy) | OWNER TO FILL | Not in repo. | `docs/proxy/desk-modes.nginx.conf:37-39` (template only) |
| SSH port | OWNER TO FILL | Not in repo. | `docs/INTERSERVER-DEPLOYMENT.md:22` |
| PostgreSQL port | `5432` in the example URL only | Example value, not verified for production. | `.env.example:11` |
| SMTP port | From `SMTP_PORT` env var | Env-driven. Production value: OWNER TO FILL. | `server/services/email-service.ts:1015` |

## 5. Health checks

| Field | Value | Status | Source |
|---|---|---|---|
| Health route | `GET /health` returns 200 with `status: ok` | Verified in repo. | `server/index.ts:180-182` |
| Detailed health route | `GET /health/detailed` | Verified in repo. Owner to confirm whether it is exposed publicly. | `server/index.ts:185` |
| Health URL on the live host | OWNER TO FILL | Not verified. | `docs/INTERSERVER_RELEASE_ARCHITECTURE.md:34` |

## 6. Database

| Field | Value | Status | Source |
|---|---|---|---|
| Engine | PostgreSQL | Verified in repo. | `docs/MIGRATION_ROLLBACK.md:3`, `server/db.ts:20-27`, `deploy.sh:82-89` |
| Connection variable | `DATABASE_URL` (env, or `.env` file) | Verified in repo. Value must not be written to the repo. | `server/db.ts:20-27`, `deploy.sh:37-55`, `.env.example:11` |
| Optional separate auth connection | `AUTH_DATABASE_URL` (falls back to main pool) | Verified in repo. Production use: OWNER TO FILL. | `server/db.ts:44-50` |
| Restricted app role | `DESK_APP_DB_ROLE`, default `desk_app` | Verified in repo (commented template). Production role: OWNER TO FILL. | `.env.example:12-13` |
| Database host, name, roles, endpoint | OWNER TO FILL | Not in repo. | `docs/INTERSERVER-DEPLOYMENT.md:24` |
| Base schema for a new database | `migrations/0000_damp_spectrum.sql`, then `npm run db:migrate` | Verified in repo. | `docs/DEPLOY_PACK.md:29` |
| Migration runner | `npm run db:migrate` → `scripts/run-safe-migration.mjs` | Verified in repo. | `package.json:23`, `deploy.sh:99-104` |

## 7. Backups and restore

| Field | Value | Status | Source |
|---|---|---|---|
| Pre-deploy backup location (local) | `$DEPLOY_BACKUP_DIR`, default `$HOME/supercharged-backups` (mode 700) | Verified in repo. Local only. | `deploy.sh:75-81`, `docs/DEPLOY_PACK.md:20` |
| Pre-deploy backup method | `pg_dump --format=custom`, then `pg_restore --list` and decode check | Verified in repo. Restore rehearsal is NOT verified. | `deploy.sh:82-97`, `docs/DEPLOY_PACK.md:20` |
| Restore command (pre-deploy dump) | `pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" <file>` | Documented. Not rehearsed. | `docs/DEPLOY_PACK.md:31` |
| Daily off-host backup schedule | Daily `pg_dump`, keep 14 copies | Owner decision recorded 2026-11-03. Not built. | `docs/BACKUP_PLAN.md:7-11`, `docs/BACKUP_PLAN.md:29-31` |
| Off-host backup location | A second hosting account controlled by the owner. Account name and access: OWNER TO FILL. | Decision recorded. Account not identified. Access rules not decided. | `docs/BACKUP_PLAN.md:11`, `docs/BACKUP_PLAN.md:20`, `docs/BACKUP_PLAN.md:33` |
| Who runs the daily job and holds the restore role | OWNER TO FILL | Not decided. | `docs/BACKUP_PLAN.md:18` |
| Encryption key holder for backups | OWNER TO FILL | Not decided. | `docs/BACKUP_PLAN.md:16` |
| Restore test cadence | OWNER TO FILL (proposed: monthly restore into scratch DB) | Not decided. No restore tested. | `docs/BACKUP_PLAN.md:19`, `docs/BACKUP_PLAN.md:31` |
| Rollback procedure | Restore the pre-deploy dump, or roll forward per the reviewed recovery plan. Do not redeploy an older revision blindly. | Documented. Per-migration rollback is tracked in #700. | `docs/DEPLOY_PACK.md:27-31`, `docs/MIGRATION_ROLLBACK.md:28` |

## 8. Deploy and release

| Field | Value | Status | Source |
|---|---|---|---|
| Deploy trigger | Manual. No workflow in `.github/workflows` deploys. | Verified in repo. | `docs/DEPLOY_PACK.md:10` |
| Deploy script | `./deploy.sh` (npm ci, build, plugin backend, backup, migrate, PM2 restart) | Verified in repo. | `deploy.sh:1-8`, `deploy.sh:24-35` |
| Who runs the deploy | OWNER TO FILL | Not in repo. | `docs/DEPLOY_PACK.md:12` |
| Release workflow (readiness) | `InterServer SaaS release readiness` (manual dispatch, validation only) | Verified in repo. It does not deploy. | `.github/workflows/interserver-release-readiness.yml:1-8` |
| Staging environment | OWNER TO FILL | Documented requirement for separate staging and production GitHub environments. Not configured in repo. | `docs/INTERSERVER-DEPLOYMENT.md:30-32` |
| Secrets storage | OWNER TO FILL (approved GitHub environment or host secret store) | Not in repo. | `docs/INTERSERVER-DEPLOYMENT.md:32` |

## 9. Owner

| Field | Value | Status | Source |
|---|---|---|---|
| Hosting account owner | OWNER TO FILL | Not in repo. | n/a |
| Production approval (release gate) | OWNER TO FILL | Required by release policy. Approver not named in repo. | `docs/INTERSERVER-DEPLOYMENT.md:32`, `docs/INTERSERVER_RELEASE_ARCHITECTURE.md:29` |
| Backup decisions | Recorded as decided by the owner on 2026-11-03 | Documented. | `docs/BACKUP_PLAN.md:7` |

## Discrepancies found while filling this in

1. `start-production.sh:4` hard-codes `/home/admin/apps/desk`. `deploy.sh` and PM2 use the name `agentlabs` (`ecosystem.config.cjs:39`), and the app folder is not stated. Owner must confirm which path and process name are live.
2. The deploy backup default (`$HOME/supercharged-backups`, `deploy.sh:75`) is on the same host as the database. The BACKUP_PLAN requires off-host copies, which are not built (`docs/BACKUP_PLAN.md:31`).
3. `docs/DEPLOY_PACK.md:20` says the default backup directory is readable only by the deploy user. The Unix user is not named anywhere in the repo.

## Not verified in this pass

- No live DNS, TLS, SSH, PM2, PostgreSQL, or health endpoint was checked. No network calls or deploy commands were run.
- No `npm install`, `db:push`, or production data was used.
