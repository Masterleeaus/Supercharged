# Titan Zero

Titan Zero is a unified business operations and AI workforce platform for service businesses. Manage customer relationships, bookings, quotes, jobs, staff, invoices and payment status in one secure workspace; automate routine work through Smart Tasks, get help from the Assistant and delegate bounded objectives to Agent Teams.

- **Website:** [titanzero.io](https://titanzero.io)
- **Application:** [titanzero.pro](https://titanzero.pro)
- **Repository:** [Masterleeaus/Titan-Zero](https://github.com/Masterleeaus/Titan-Zero)

## Product

| Domain | Responsibilities |
| --- | --- |
| Business management | Customers, services, quotes, jobs, staff assignment, completion, invoices and payment tracking |
| Scheduling and dispatch | Availability, bookings, calendars, rescheduling, cancellation and field coordination |
| AI workforce | Reactive Assistant, proactive Agent Teams and deterministic-first Smart Tasks |
| Customer engagement | Chatbot, knowledge, inbox, voice, messaging, campaigns and lead capture |
| Workforce development | Competency records, assessments and learning |
| Platform | Native identity, companies, permissions, entitlements, audit, connectors and shared runtime |

These are modules of one application, not separate products. The full product catalogue is broader than the launch scope.

**Readiness:** The presence of a UI, route, dependency, agent definition or provider adapter does not certify a working end-to-end capability. See [release gate #473](https://github.com/Masterleeaus/Titan-Zero/issues/473) for the mounted and staging acceptance still required.

## Launch scope

The release journey is **sign in → onboarding → customer/service → booking → quote → job → staff assignment → completion → invoice → payment status**.

Launch also requires the shared bounded AI runtime, reactive Assistant, Sales, Operations and Finance Administration Agent Teams, and four Smart Task outcomes: booking reminder, quote follow-up, overdue invoice reminder and safe job completion. Onboarding uses 2–3 business screens and editable defaults; the Smart Task settings use simple outcome cards with a free-text addition field. Core operations work without an AI provider.

Front Desk (Scheduling & Enquiries Manager) remains an independently usable WordPress plugin; connected mode uses signed, tenant-bound Titan Zero services. See [MVP scope](docs/MVP_SCOPE.md) and [Front Desk integration](docs/FRONT_DESK_CONNECTION.md).

## Architecture

React/Vite client, TypeScript/Express server and managed PostgreSQL/Drizzle schema. Titan Zero owns native identity, tenant membership, authorization, business records and its ordered migration registry. One canonical writer per entity; shared event, policy, approval and receipt contracts across modules. Deterministic logic precedes optional bounded model inference. External connectors use tenant-scoped credentials, separate from user authentication.

| Location | Responsibility |
| --- | --- |
| `client/` | Application UI, customer and workforce interfaces |
| `server/auth/`, `server/routes/` | Authentication, API and tenant enforcement |
| `server/modules/` | Business, booking, chatbot, comms, inbox, marketing and approvals |
| `server/workforce/`, `server/intelligence/`, `server/services/` | Workforce, Smart Tasks, decision/context logic and shared model services |
| `server/engines/`, `server/integrations/`, `server/connectors/` | Engine contracts and integration adapters |
| `shared/`, `migrations/` | Shared contracts, database schema and ordered migrations |
| `tests/`, `scripts/` | Verification, migration and release tooling |
| `docs/` | Current architecture, operational contracts and roadmap references |

See [workspace architecture](docs/UNIFIED_WORKSPACE_ARCHITECTURE.md), [AI architecture](docs/AI_WORKFORCE_ARCHITECTURE.md) and [intelligence architecture](docs/UNIFIED_INTELLIGENCE_ARCHITECTURE.md).

## Development

Node.js 22.13+ and a disposable PostgreSQL database are required. Configure local secrets outside Git using the documented environment contract.

```bash
npm ci
npm run dev
npm run build
npm run lint
npm run check
npm run typecheck:strict
npm test
```

Run `npm run boot:check` only against an explicitly disposable database. Use the reviewed `npm run db:migrate` workflow, never an unreviewed production schema push. See [installation](INSTALLATION.md).

## Roadmap and release

[Roadmap #615](https://github.com/Masterleeaus/Titan-Zero/issues/615) tracks launch work. [Release gate #473](https://github.com/Masterleeaus/Titan-Zero/issues/473) owns integrated evidence. [Post-MVP #637](https://github.com/Masterleeaus/Titan-Zero/issues/637) owns deferred work. [Status](STATUS.md) distinguishes source presence from verified readiness.

Read [START_HERE.md](START_HERE.md) before contributing and use the [documentation index](docs/README.md). Preserve applicable third-party licences, notices, stable API contracts and migration identifiers. A source file, UI or merged PR alone is not proof of a released feature.
