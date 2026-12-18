#!/bin/bash
set -e

# DEPLOY_ENV unset means production (issue #473): this folder, port 5000, unchanged.
# DEPLOY_ENV=staging needs STAGING_APP_DIR and STAGING_PORT, must not use the production folder or port,
# so a staging start on the production host can't take over production's port or code.
DEPLOY_ENV="${DEPLOY_ENV:-production}"
PRODUCTION_DIR="/home/admin/apps/desk"
PRODUCTION_PORT="5000"
case "$DEPLOY_ENV" in
    production)
        APP_DIR="$PRODUCTION_DIR"
        APP_PORT_VALUE="$PRODUCTION_PORT"
        ;;
    staging)
        APP_DIR="${STAGING_APP_DIR:-}"
        APP_PORT_VALUE="${STAGING_PORT:-}"
        if [ -z "$APP_DIR" ] || [ -z "$APP_PORT_VALUE" ]; then
            echo "start-production.sh: DEPLOY_ENV=staging needs STAGING_APP_DIR and STAGING_PORT." >&2
            exit 1
        fi
        if [ "$APP_DIR" = "$PRODUCTION_DIR" ]; then
            echo "start-production.sh: STAGING_APP_DIR must not be the production folder ($PRODUCTION_DIR)." >&2
            exit 1
        fi
        if ! [[ "$APP_PORT_VALUE" =~ ^[0-9]+$ ]] || [ "$APP_PORT_VALUE" -lt 1 ] || [ "$APP_PORT_VALUE" -gt 65535 ]; then
            echo "start-production.sh: STAGING_PORT must be a TCP port number." >&2
            exit 1
        fi
        if [ "$APP_PORT_VALUE" = "$PRODUCTION_PORT" ]; then
            echo "start-production.sh: STAGING_PORT must not be the production port ($PRODUCTION_PORT)." >&2
            exit 1
        fi
        ;;
    *)
        echo "start-production.sh: DEPLOY_ENV must be 'production' (default) or 'staging', found '$DEPLOY_ENV'." >&2
        exit 1
        ;;
esac

cd "$APP_DIR"

# Target is Node 22, matching the Dockerfile.
# NODE_BIN may point at a Node 22 binary; otherwise the first `node` on PATH is used.
NODE_BIN="${NODE_BIN:-node}"
NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" != "22" ]; then
    echo "start-production.sh: Node 22 is required, found major version $NODE_MAJOR" >&2
    exit 1
fi

export NODE_ENV=production
export PORT="$APP_PORT_VALUE"
export APP_PORT="$APP_PORT_VALUE"

exec "$NODE_BIN" \
    "$APP_DIR/dist/index.js"
