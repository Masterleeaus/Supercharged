# Titan Zero workspace architecture

## System boundary

Titan Zero is one modular business application at [titanzero.pro](https://titanzero.pro). [titanzero.io](https://titanzero.io) is the public website. Front Desk is an optional WordPress distribution and integration channel, with independent Free local booking. There is one platform identity, tenant, entitlement and business data authority; no separate identity or business application is required.

## Layers

| Layer | Contract |
| --- | --- |
| React/Vite client | Authenticated workspace, guided onboarding, business operations and AI controls |
| TypeScript/Express API | Native sessions, account recovery, membership, permissions, API validation and tenant context |
| Business domains | Customers, properties, services, bookings, quotes, jobs, staff, completion, invoices, payments |
| Intelligence | Deterministic resolution, shared model routing, Assistant, Agent Teams and Smart Tasks |
| Customer engagement | Chatbot, voice, inbox, messaging, campaigns, knowledge and lead capture |
| Workforce | Staff eligibility, competencies, learning and assessments |
| Integration | Tenant-scoped connectors, signed Front Desk API, provider adapters and reusable engines |
| Data | Managed PostgreSQL, Drizzle contracts, ordered migrations, domain ownership, events and audit |

Code entry points are `client/`, `server/auth/`, `server/routes/`, `server/modules/`, `server/workforce/`, `server/intelligence/`, `server/engines/`, `server/connectors/`, `shared/` and `migrations/`.

## Identity and data

Derive company and actor context server-side. Enforce membership, permissions, least privilege and PostgreSQL row-level security. External OAuth credentials are per company and encrypted; external OAuth is not the platform login. Each business entity has one canonical writer. Use typed APIs/events, transactional invariants, idempotency and durable outcome receipts across domains. Never write another domain's tables directly. Validate fresh database bootstrap, upgrades, recovery and two-company isolation before release.

## AI and automation

Assistant reacts to explicit requests. Agent Teams pursue authorized goals and subscribed events with budget, pause/stop and human approval. Smart Tasks run explicit event/schedule workflows using deterministic predicates and native tools first. All share the same tenant, policy, capability and model runtime. Use structured facts, cache, bounded context, usage reservation and settlement; clarify missing consequential facts. External or irreversible effects require applicable consent and approval.

Five functional teams are Sales, Operations, Finance Administration, Customer Service and Growth. Reusable capability domains are shared skills, not separate products.

## Release boundary

[MVP scope](MVP_SCOPE.md) is the only launch scope specification: core business lifecycle, native identity, onboarding, signed Front Desk connection, shared model runtime, Assistant, three launch teams and four launch Smart Task outcomes. Core workflows must work when models are unavailable. Additional capabilities are governed by [post-MVP #637](https://github.com/Masterleeaus/Titan-Zero/issues/637), including advanced intelligence, connectors, communications, chatbot, growth and learning. Source presence does not prove deployment.

See [AI workforce architecture](AI_WORKFORCE_ARCHITECTURE.md), [intelligence architecture](UNIFIED_INTELLIGENCE_ARCHITECTURE.md), [tenancy](TENANCY.md), [release gate #473](https://github.com/Masterleeaus/Titan-Zero/issues/473) and [roadmap #615](https://github.com/Masterleeaus/Titan-Zero/issues/615).
