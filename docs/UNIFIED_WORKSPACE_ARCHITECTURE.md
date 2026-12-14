# Supercharged unified business workspace

**Decision date:** 14 December 2026  
**Status:** Owner-approved target architecture; implementation and migration remain subject to issue acceptance.

## Decision

Supercharged is the **only Titan Zero business application**. Customers use one business application, one identity system and one authenticated workspace. Sorted, Scheduled and Skilled are donor repositories whose required capabilities become Supercharged modules. Central and Logto are retired from the target architecture.

This is a product and experience consolidation, not an instruction to blindly merge repositories, collapse all services into a monolith or perform an unsafe big-bang database migration.

## Product and infrastructure layers

| Layer | Responsibility |
| --- | --- |
| titanzero.io | Public marketing, product information, pricing, documentation and support website. |
| titanzero.pro | Supercharged registration, login, account recovery and authenticated workspace entry point. |
| Supercharged | Sole business application; native identity, tenant model, entitlements, audit, database, migration registry, business modules, AI and connectors. |
| Sorted donor | Business Management source code and data during staged migration; target module is inside Supercharged. |
| Scheduled donor | Scheduling & Dispatch and retained Website & Lead Capture source code/data during staged migration; target modules are inside Supercharged. |
| Skilled donor | Workforce, Learning & Competency source code/data during staged migration; target module is inside Supercharged. |
| Central donor | Historical source for required platform capabilities; only required behaviour is reimplemented/adapted natively in Supercharged. |
| Front Desk | WordPress plugin/distribution channel; standalone Free local booking remains functional. |

## Identity, tenancy and database invariant

Supercharged owns user authentication, sessions, account recovery, companies, memberships, roles, permissions, entitlements, audit and the target managed PostgreSQL database with one ordered Supercharged-owned migration registry. Central is not an identity, entitlement, policy or migration authority. Logto is not used.

External provider OAuth is distinct from user authentication and is stored per company in Supercharged's encrypted connector credential vault.

Use canonical `company_id` tenancy, explicit domain ownership, least privilege, authenticated internal APIs/events, idempotency and one canonical writer per entity. This is the target contract, not proof that donor data or services have already migrated.

## First-release MVP boundary — 14 December 2026

The full module catalogue below is the long-term product architecture, not a commitment to deliver every module before MVP. The first release is the smallest tenant-safe service-business workflow:

**Sign in → customer/service → booking → quote → job → staff assignment → completion → invoice/payment status.**

MVP includes Supercharged-native auth and tenant enforcement, basic business records and booking, the minimum Front Desk connected contract while preserving independent Free booking, Central/Logto dependency retirement, and release/migration safety. A reactive user-directed Assistant is optional and cannot block the business workflow.

**Post-MVP:** proactive Agent Teams, Smart Tasks, hosted voice/telephony, customer chatbot and advanced RAG, inbox/campaigns, broad third-party connector/sync catalogue, workforce learning/competencies, and website/page builder. These are tracked in [#637](https://github.com/Masterleeaus/Supercharged/issues/637) and must not be treated as MVP release blockers. Full acceptance is in [docs/MVP_SCOPE.md](MVP_SCOPE.md).

## Supercharged workspace modules (long-term product architecture; not all MVP scope)

1. AI Workforce — reactive Assistant, proactive Agent Teams and deterministic Smart Tasks.
2. Business Management — customers, properties, quotes, rate cards, jobs, field execution, evidence, invoices, payment status and staff operations (Sorted donor).
3. Scheduling & Dispatch — services, availability, bookings, calendars, recurring appointments, reschedule/cancel, staff allocation and dispatch (Scheduled donor).
4. Website & Lead Capture — page/site tools, landing pages, templates and enquiry capture where retained in approved product scope (Scheduled donor).
5. Communications & Growth — inbox, voice, messaging, campaigns, reviews and customer engagement.
6. Workforce, Learning & Competency — learning content, assessments, verified competencies, evidence, expiry and eligibility (Skilled donor).

## AI operating model

- **Assistant:** reactive and user-directed.
- **Agent Teams:** proactive and goal-driven, activated by authorised events or approved objectives, with checkpoints and human oversight.
- **Smart Tasks:** recurring, scheduled or event-triggered workflows; deterministic execution first, optional narrow AI step only when needed.

Five functional teams: Sales, Customer Service, Growth, Operations and Finance Administration. Nine reusable capability domains are shared skill/tool packs, not separate AI teams or products.

## Source-code migration owners

- Sorted → [#629 Business Management](https://github.com/Masterleeaus/Supercharged/issues/629) — [donor repository](https://github.com/Masterleeaus/Sorted).
- Scheduled → [#630 Scheduling & Dispatch](https://github.com/Masterleeaus/Supercharged/issues/630) — [donor repository](https://github.com/Masterleeaus/Scheduled).
- Skilled → [#631 Workforce, Learning & Competency](https://github.com/Masterleeaus/Supercharged/issues/631) — [donor repository](https://github.com/Masterleeaus/Skilled).
- Central → [#632 capability extraction and dependency retirement](https://github.com/Masterleeaus/Supercharged/issues/632) — [donor repository](https://github.com/Masterleeaus/Central).

Each workstream requires source-to-target inventory, provenance/licence review, retained/rejected scope, code adaptation, canonical data ownership, tenant/security tests, data reconciliation, rollback and staging evidence. Preserve donor repositories and data until acceptance. Do not create permanent donor API authorities, duplicate records or dual writers.

## Front Desk boundary

Front Desk remains the WordPress plugin and distribution channel. Its standalone Free local booking must work without Supercharged. Connected/hosted capabilities use signed, authenticated, tenant-scoped Supercharged APIs and explicit pairing/consent. Do not create a separate Front Desk Pro app or a second AI runtime.

## Migration and release strategy

1. Inventory donor source, dependencies, data entities, migrations, licensing and consumers.
2. Map retained capabilities into canonical Supercharged modules and resolve overlap before porting.
3. Port/adapt code into Supercharged without copying separate app shells, auth systems or database authorities.
4. Migrate/reconcile data with tested rollback and one canonical writer per entity.
5. Prove fresh install, upgrade, tenant isolation, event replay and end-to-end enquiry → booking → quote → approval → job → staff eligibility → completion/evidence → invoice → payment.
6. Retire donor deployments only after production acceptance, support readiness and rollback proof.

## Cost and reliability principles

- Event-driven execution over continuous polling.
- Deterministic predicates and templates before model calls.
- AI only for ambiguity, classification, extraction, summarisation, drafting or bounded planning.
- Compact structured context, persisted summaries, caching and deduplication.
- Typed tool contracts, bounded outputs, model routing and per-company budgets.
- Atomic usage reservation and actual usage settlement.
- Human approval for externally visible, financial or irreversible actions.
- Pause/stop, retries, dead-letter handling and truthful outcome receipts.

## Delivery issues

- [#615 master roadmap](https://github.com/Masterleeaus/Supercharged/issues/615)
- [#471 native identity and tenant security](https://github.com/Masterleeaus/Supercharged/issues/471)
- [#474 shared AI runtime](https://github.com/Masterleeaus/Supercharged/issues/474)
- [#476 connector platform](https://github.com/Masterleeaus/Supercharged/issues/476)
- [#477 Front Desk integration](https://github.com/Masterleeaus/Supercharged/issues/477)
- [#489 five Agent Teams and nine capability domains](https://github.com/Masterleeaus/Supercharged/issues/489)
- [#613 Smart Tasks](https://github.com/Masterleeaus/Supercharged/issues/613)
- [#614 unified workspace acceptance](https://github.com/Masterleeaus/Supercharged/issues/614)

