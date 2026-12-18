#!/bin/bash
# Deploys the code that is already in this folder (issue #702). It does not fetch code: put the reviewed
# revision here first (see docs/DEPLOY_PACK.md, "Current deploy path"). Order:
#   1. check Node 22 and the lockfile, install exactly the locked packages (npm ci);
#   2. build the app and the plugin backend, so a failed build changes nothing on the database;
#   3. back up the database (pg_dump), then apply the migrations (npm run db:migrate);
#   4. restart the app only after every migration succeeded.
# Any failed step stops the deploy, and the running app keeps running on the old code.
set -euo pipefail

cd "$(dirname "$0")"

echo "Deploying the code already in $(pwd). This script does not pull code."

echo "Checking Node version (Node 22.13+ required)..."
node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major !== 22 || minor < 13) { console.error("Node 22.13+ is required, found " + process.versions.node); process.exit(1); }'

# Target selection (issue #473). Unset DEPLOY_ENV means production, exactly as before: PM2 name agentlabs,
# port 5000, DATABASE_URL from the environment or .env. DEPLOY_ENV=staging uses only STAGING_* variables,
# never the production name, port, .env or DATABASE_URL, so a staging run on the production host can't
# restart production or migrate its database.
DEPLOY_ENV="${DEPLOY_ENV:-production}"
PRODUCTION_PM2_NAME="agentlabs"
PRODUCTION_PORT="5000"
case "$DEPLOY_ENV" in
  production)
    PM2_APP_NAME="$PRODUCTION_PM2_NAME"
    APP_PORT="$PRODUCTION_PORT"
    ;;
  staging)
    PM2_APP_NAME="${STAGING_PM2_NAME:-}"
    APP_PORT="${STAGING_PORT:-}"
    if [ -z "$PM2_APP_NAME" ] || [ -z "$APP_PORT" ] || [ -z "${STAGING_DATABASE_URL:-}" ]; then
      echo "Stopped: a staging deploy needs STAGING_PM2_NAME, STAGING_PORT and STAGING_DATABASE_URL. Nothing was installed, migrated or restarted." >&2
      exit 1
    fi
    if ! [[ "$PM2_APP_NAME" =~ ^[A-Za-z0-9_-]+$ ]]; then
      echo "Stopped: STAGING_PM2_NAME may contain only letters, digits, '_' and '-'." >&2
      exit 1
    fi
    if ! [[ "$APP_PORT" =~ ^[0-9]+$ ]] || [ "$APP_PORT" -lt 1 ] || [ "$APP_PORT" -gt 65535 ]; then
      echo "Stopped: STAGING_PORT must be a TCP port number." >&2
      exit 1
    fi
    if [ "$PM2_APP_NAME" = "$PRODUCTION_PM2_NAME" ]; then
      echo "Stopped: STAGING_PM2_NAME must not be the production PM2 name ($PRODUCTION_PM2_NAME)." >&2
      exit 1
    fi
    if [ "$APP_PORT" = "$PRODUCTION_PORT" ]; then
      echo "Stopped: STAGING_PORT must not be the production port ($PRODUCTION_PORT)." >&2
      exit 1
    fi
    ;;
  *)
    echo "Stopped: DEPLOY_ENV must be 'production' (default) or 'staging', found '$DEPLOY_ENV'." >&2
    exit 1
    ;;
esac
export PM2_APP_NAME

# Host, port and database name of a postgres URL. Credentials and the URL itself are never printed.
db_fingerprint() {
  DB_URL_TO_CHECK="$1" node -e '
    try {
      const u = new URL(process.env.DB_URL_TO_CHECK);
      if (!/^postgres(ql)?:$/.test(u.protocol)) process.exit(1);
      const db = decodeURIComponent(u.pathname.replace(/^\/+/, "")).toLowerCase();
      if (!u.hostname || !db) process.exit(1);
      process.stdout.write([u.hostname.toLowerCase(), u.port || "5432", db].join("|"));
    } catch { process.exit(1); }'
}

if [ "$DEPLOY_ENV" = "staging" ]; then
  # Staging uses only STAGING_DATABASE_URL. It must differ from the production database, which the operator
  # names explicitly with PRODUCTION_DATABASE_URL. .env is not used for staging because it may hold production.
  if [ -z "${PRODUCTION_DATABASE_URL:-}" ]; then
    echo "Stopped: staging needs PRODUCTION_DATABASE_URL so the staging database can be checked against production. Nothing was installed, migrated or restarted." >&2
    exit 1
  fi
  if ! STAGING_DB_FINGERPRINT="$(db_fingerprint "$STAGING_DATABASE_URL")"; then
    echo "Stopped: STAGING_DATABASE_URL is not a valid postgres URL with a database name." >&2
    exit 1
  fi
  if ! PRODUCTION_DB_FINGERPRINT="$(db_fingerprint "$PRODUCTION_DATABASE_URL")"; then
    echo "Stopped: PRODUCTION_DATABASE_URL is not a valid postgres URL with a database name." >&2
    exit 1
  fi
  if [ "$STAGING_DB_FINGERPRINT" = "$PRODUCTION_DB_FINGERPRINT" ] || [ "$STAGING_DATABASE_URL" = "$PRODUCTION_DATABASE_URL" ]; then
    echo "Stopped: STAGING_DATABASE_URL points at the production database (same host, port and database name). Nothing was migrated." >&2
    exit 1
  fi
  export DATABASE_URL="$STAGING_DATABASE_URL"
  export PORT="$APP_PORT"
  export APP_PORT
fi

echo "Checking the lockfile..."
if [ ! -f package-lock.json ]; then
  echo "Stopped: package-lock.json is missing, so the packages CI tested can't be installed." >&2
  exit 1
fi

echo "Installing the locked dependencies (npm ci)..."
# npm ci refuses when package.json and package-lock.json disagree, and never rewrites the lockfile.
if ! npm ci; then
  echo "Stopped: npm ci failed. If it says package.json and package-lock.json are out of sync, fix the lockfile in a pull request; don't run npm install on the server." >&2
  exit 1
fi

echo "Building the app..."
npm run build

echo "Building the plugin backend..."
node scripts/build-plugin-backend.js

# DATABASE_URL comes from the environment, or from .env the same way the migration runner reads it.
if [ -z "${DATABASE_URL:-}" ] && [ -f .env ]; then
  DATABASE_URL="$(node -e '
    const fs = require("fs");
    for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i !== -1 && t.slice(0, i).trim() === "DATABASE_URL") {
        process.stdout.write(t.slice(i + 1).trim().replace(/^["\x27]|["\x27]$/g, ""));
        break;
      }
    }')"
  export DATABASE_URL
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "Stopped: DATABASE_URL is not set (environment or .env). Nothing was migrated or restarted." >&2
  exit 1
fi

# Never interpret a PM2 inspection failure as evidence that the application is absent.
# jlist can contain environment variables: parse locally without logging its contents.
pm2_presence() {
  pm2 jlist | node -e '
    try {
      const rows = JSON.parse(require("fs").readFileSync(0, "utf8"));
      if (!Array.isArray(rows) || rows.some(row => !row || typeof row.name !== "string")) process.exit(1);
      const count = rows.filter(row => row.name === process.env.PM2_APP_NAME).length;
      if (count > 1) process.exit(1);
      process.stdout.write(count === 1 ? "present" : "absent");
    } catch { process.exit(1); }'
}

if ! pm2_presence >/dev/null; then
  echo "Stopped: cannot verify a unique PM2 application registration. Check PM2 before migrating." >&2
  exit 1
fi

BACKUP_DIR="${DEPLOY_BACKUP_DIR:-$HOME/supercharged-backups}"
if ! command -v pg_dump >/dev/null 2>&1 || ! command -v pg_restore >/dev/null 2>&1; then
  echo "Stopped: pg_dump and pg_restore are needed for the backup before migrations. Install the PostgreSQL client tools." >&2
  exit 1
fi
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
BACKUP_TMP="$(umask 077; mktemp "$BACKUP_DIR/pre-deploy-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX.partial")"
BACKUP_FILE="${BACKUP_TMP%.partial}.dump"
# An interrupted or failed backup must never appear as a completed recovery point.
trap 'rm -f -- "$BACKUP_TMP"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
echo "Backing up the database..."
( umask 077; pg_dump --format=custom --no-owner --file="$BACKUP_TMP" --dbname="$DATABASE_URL" )
pg_restore --list "$BACKUP_TMP" >/dev/null
# Listing only reads the catalogue. Decode the archive data as well, without connecting to a DB.
pg_restore --file=/dev/null "$BACKUP_TMP"
# Same-directory hard link publishes atomically and refuses to overwrite a prior backup.
ln -- "$BACKUP_TMP" "$BACKUP_FILE"
rm -- "$BACKUP_TMP"
trap - EXIT INT TERM
echo "Backup archive decoded successfully: $BACKUP_FILE (restore rehearsal still required)."

echo "Applying database migrations (npm run db:migrate)..."
if ! npm run db:migrate; then
  echo "Stopped: a migration failed. The app was not restarted; verify the database and old app before retrying." >&2
  echo "Earlier migrations may have committed. Investigate and follow the approved recovery procedure. The pre-migration backup is $BACKUP_FILE" >&2
  exit 1
fi

echo "Restarting PM2 $PM2_APP_NAME (app listens on port $APP_PORT)..."
if ! presence="$(pm2_presence)"; then
  echo "Stopped: cannot verify PM2 registration after migration. Do not start a second process; inspect PM2 and the backup." >&2
  exit 1
fi
# --update-env is used only for staging, so the restarted process picks up STAGING_* values; production is unchanged.
RESTART_FLAGS=()
if [ "$DEPLOY_ENV" = "staging" ]; then
  RESTART_FLAGS=(--update-env)
fi
if [ "$presence" = "present" ]; then
  if ! pm2 restart "$PM2_APP_NAME" ${RESTART_FLAGS[@]+"${RESTART_FLAGS[@]}"}; then
    echo "Stopped: PM2 restart failed. No fallback start attempted; inspect PM2 and the backup." >&2
    exit 1
  fi
else
  if ! pm2 start npm --name "$PM2_APP_NAME" -- run start; then
    echo "Stopped: PM2 initial start failed. Inspect PM2 and the backup." >&2
    exit 1
  fi
fi

echo "Deployment finished. Pre-migration backup: $BACKUP_FILE"
