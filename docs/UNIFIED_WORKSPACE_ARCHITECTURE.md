# Supercharged unified business workspace

**Decision date:** 14 December 2026  
**Status:** Owner-approved target architecture; implementation and migration remain subject to issue acceptance.

## Decision

Supercharged becomes the single customer-facing business workspace and AI workforce platform. Customers should not need separate customer-facing applications for AI, jobs/quotes/invoices and scheduling merely because those capabilities originated in different repositories.

This is a **product and experience consolidation**, not an instruction to blindly merge repositories, collapse all services into a monolith or perform an unsafe big-bang database migration.

## Product and infrastructure layers

| Layer | Responsibility |
| --- | --- |
| Logto | Canonical identity provider; keeps its own isolated PostgreSQL database. |
| Central | OIDC coordination, canonical companies/memberships, entitlements, permissions/contracts and migration governance for the separate shared Titan application database. |
| Supercharged | Unified customer-facing workspace, AI workforce, communications, Smart Tasks, connectors and cross-domain workflow orchestration. |
| Sorted capabilities | Business Management: customers, quotes, jobs, field execution, invoices and staff. |
| Scheduled capabilities | Scheduling & Dispatch: bookings, calendars, availability, recurring appointments, staff allocation and dispatch; also Website & Lead Capture/page building. |
| Skilled | Learning, curriculum, assessments and verified competencies. |
| Front Desk | Standalone-capable WordPress entry point; local Free booking remains usable without hosted AI. |

## Database invariant

Logto's PostgreSQL database is isolated and is not the Titan business-data database. Central and Titan applications target one separate shared PostgreSQL database, with distinct least-privilege service roles, canonical company UUIDs and one ordered migration authority governed by Central (ADR-009/010). This target does not certify that any particular app has completed migration or production cutover.

## Supercharged workspace modules

1. AI Workforce — Assistant, Agent Teams and Smart Tasks.
2. Business Management — Sorted capabilities.
3. Scheduling & Dispatch — Scheduled booking/calendar capabilities.
4. Website & Lead Capture — Scheduled page builder, landing pages and enquiry capture.
5. Communications & Growth — inbox, voice, messaging, campaigns, social, reviews and customer engagement.
6. Training & Competency — authorised Skilled workflows and competency views, with Skilled retaining assessment authority.

## AI operating model

- **Assistant:** reactive, user-directed.
- **Agent Teams:** proactive, goal-driven, activated by authorised events or explicit objectives.
- **Smart Tasks:** recurring, scheduled or event-triggered automations; deterministic workflow first, optional narrow AI step only when needed.

Five reusable functional teams:
- Sales
- Customer Service
- Growth
- Operations
- Finance Administration

The nine WordPress catalogue domains remain reusable capability/skill packs used by these teams. Do not create nine independent AI runtimes or nine always-running teams.

## Source-of-truth boundaries

| Data/action | Authority |
| --- | --- |
| Login identity | Logto |
| Company, membership, entitlement, shared migration registry | Central |
| Bookings, calendars, availability | Scheduled |
| Customers, quotes, jobs, invoices, field execution | Sorted |
| Learning, assessments, verified competencies | Skilled |
| AI orchestration, communications, Smart Tasks, unified workspace | Supercharged |

AI may propose, draft, classify and coordinate. A mutation is complete only when the authoritative domain API confirms it. Cross-domain operations use authenticated versioned APIs/events, idempotency, correlation IDs and audit receipts. No direct cross-product writes, duplicate canonical records or dual booking writers.

## Migration strategy

1. Build the unified Supercharged navigation and company context.
2. Integrate existing Sorted and Scheduled workflows through their APIs/contracts.
3. Reconcile identity, entitlements and tenant boundaries through Central.
4. Migrate data and domain services incrementally under Central's ordered migration authority.
5. Prove fresh install, upgrade, rollback, data reconciliation, two-company isolation, event replay and end-to-end workflows.
6. Retire standalone customer-facing products only after explicit cutover acceptance, support readiness and rollback proof.

Preserve each repository and its migration history until its domain has passed the relevant gates. Existing users and standalone product behaviour must not be broken during transition.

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

- [#471 Central identity and tenant model](https://github.com/Masterleeaus/Supercharged/issues/471)
- [#474 Shared AI runtime](https://github.com/Masterleeaus/Supercharged/issues/474)
- [#476 Connector platform](https://github.com/Masterleeaus/Supercharged/issues/476)
- [#477 Front Desk and any-platform connector](https://github.com/Masterleeaus/Supercharged/issues/477)
- [#489 Five Agent Teams and nine capability domains](https://github.com/Masterleeaus/Supercharged/issues/489)
- [#613 Smart Tasks](https://github.com/Masterleeaus/Supercharged/issues/613)
- [#614 Unified business workspace](https://github.com/Masterleeaus/Supercharged/issues/614)

Cross-repository references:
- [Central ADR-009/010](https://github.com/Masterleeaus/Central/blob/main/TITAN_ARCHITECTURE_DECISIONS.md)
- [Sorted](https://github.com/Masterleeaus/Sorted)
- [Scheduled](https://github.com/Masterleeaus/Scheduled)
- [Skilled](https://github.com/Masterleeaus/Skilled)
- [Front Desk](https://github.com/Masterleeaus/Titan-Zero-Trades-Front-Desk)
