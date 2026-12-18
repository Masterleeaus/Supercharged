# Titan Zero installation and deployment

## Prerequisites

Node.js 22.13+ (root package requirement), npm, a supported PostgreSQL instance, and a configured environment. Use a disposable local database for testing; never use production credentials in development. Optional provider credentials are needed only for the features being verified.

## Local development

```bash
git clone https://github.com/Masterleeaus/Titan-Zero.git
cd Titan-Zero
npm ci
```

Review `.env.example` and populate the required values through local environment configuration or an approved secret store. Keep secrets out of Git, logs and URLs. Review the migration journal, safe migration runner and [tenancy contract](docs/TENANCY.md) before database setup.

```bash
npm run db:migrate
npm run dev
```

Run migrations only with an explicitly selected local/disposable database or an approved deployment procedure. Follow setup and sign-in in the application. Configure connectors and AI providers only as needed; the core business workflow must remain usable without a model.

## Verification

```bash
npm run build
npm run lint
npm run check
npm run typecheck:strict
npm test
# Disposable database only:
npm run boot:check
```

## Production

Use the reviewed deployment scripts and infrastructure contract; inspect [deployment pack](docs/DEPLOY_PACK.md) and [release gate #473](https://github.com/Masterleeaus/Titan-Zero/issues/473). Build the exact approved commit, configure secure secrets, TLS, session settings and verified application origin at `titanzero.pro`. The public website is `titanzero.io`. Back up data and prove migration/recovery before rollout. Start the built artifact using `npm run start` only in a correctly configured environment. Verify health, authentication, isolation, business lifecycle and enabled integrations before release. Do not use `npm run db:push` as an unreviewed production migration.

See [backup plan](docs/BACKUP_PLAN.md), [migration rollback](docs/MIGRATION_ROLLBACK.md) and [Front Desk connection](docs/FRONT_DESK_CONNECTION.md).

### Existing deployment identifiers

Keep existing PM2 service identifiers, database names and package paths until an approved migration changes them. `agentlabs` is the existing process name, not a product name. The reviewed deploy script uses `pm2 start npm --name "agentlabs" -- run start` only for a first start under the selected environment. Use the approved runbook for existing processes; do not create a second service or infer a database name from the product brand.
