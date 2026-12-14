# Supercharged — AI workforce and communications architecture

**Scope and acceptance guide, 18 November 2026.** This documents required controls and the existing product direction; it does not certify agents, provider integrations or production deployment. Read [root README](../README.md), [modes](modes/README.md), [status](../STATUS.md) and [Central integration handbook](https://github.com/Masterleeaus/Central/blob/main/docs/INTEGRATION_HANDBOOK.md).

## Purpose and product boundary

Supercharged is the unified customer-facing business workspace and owns tenant-scoped communications, inbox, voice/messaging, campaigns, AI orchestration, Smart Tasks, connector workflows and the integrated application shell. It coordinates but does not create competing authoritative records. Logto is the identity provider with its own isolated database; Central supplies verified OIDC/company/membership/entitlement context and governs the separate shared application PostgreSQL database. Scheduled remains the booking/calendar authority; Sorted remains the jobs/quotes/invoices/field-work authority; Skilled remains the learning/assessment/competency authority until each domain has passed explicit migration/cutover acceptance. The Front Desk WordPress plugin remains independently usable for local Free booking.

## Agent execution contract

1. **Trigger:** inbound message, voice event, approved workflow, schedule or human instruction, with recorded origin and consent.
2. **Context:** verified Central company UUID, caller identity, roles, entitlement, purpose and bounded knowledge sources; reject untrusted tenant IDs and prompt-injected tool instructions.
3. **Plan:** model can classify, draft or recommend actions. The plan itself has no authority to mutate business records.
4. **Policy:** deterministic engine checks tool allowlist, arguments/schema, risk level, company/object scope, consent, spending/calling limits and human approval requirements.
5. **Execute:** approved tool invokes the **owning service's** authenticated API, not a direct cross-product database write; mutating calls carry idempotency keys.
6. **Receipt:** store outcome, correlation, redacted audit trail, retries and errors; communicate pending/failed/completed truthfully.
7. **Recovery:** timeout, duplicate provider webhook, revoked authorization, human takeover and provider outage must fail closed or reconcile safely.

## Customer communication requirements

- Unified inbox and conversation history with company scoping, participant identity, assignment and handoff.
- Consent and suppression for marketing; provider-specific call/SMS/email rules, opt-out and retention controls.
- Signed or otherwise strongly authenticated webhooks, raw-body validation where required, replay protection, URL allowlists for remote media and secrets rotation.
- Voice agent tools cannot place calls, charge, reschedule or modify bookings without explicit deterministic authorization and verified customer/company scope.
- Provider adapters must report real availability and failures; a configured adapter or UI alone does not establish successful end-to-end operation.

## Connector lifecycle

Discover manifest → verify licensing/provenance → register allowed capabilities → company-scoped OAuth/secret provisioning → test least-privilege API access → initial sync → incremental replay/idempotency → revocation and credential rotation → audit and deprovision. No connector should create a parallel source of truth for Scheduled or Sorted data.

## Validation matrix

| Area | Minimum evidence |
| --- | --- |
| Agent tools | Schema validation, allowlist, authorization, approval, idempotency and audit tests |
| Identity | Cross-company denial, revoked access, expired entitlements, service-audience checks |
| Voice | Real sandbox call/webhook, signature verification, replay and outage tests |
| Messaging | Consent, suppression, opt-out, delivery receipts and retry behaviour |
| Booking | AI request invokes Scheduled authoritative API; conflict and timeout recovery |
| Integrations | Per-company credential isolation, rotation, webhook replay and provider sandbox |
| Operations | Observability, rate/abuse controls, redaction, rollback and escalation |

## Current evidence and unresolved work

The inherited codebase and historical held patches contain proposed fixes and draft migrations. A patch README is not proof that the patch was merged or deployed. In particular, review the [play-audio webhook authentication design](pending/held-patches/04-play-audio-hmac/README.md) before any provider rollout; it describes an unresolved signing capability mismatch. Track actual acceptance in [Supercharged issues](https://github.com/Masterleeaus/Supercharged/issues?q=is%3Aissue+is%3Aopen), including [#317](https://github.com/Masterleeaus/Supercharged/issues/317), [#318](https://github.com/Masterleeaus/Supercharged/issues/318), [#349](https://github.com/Masterleeaus/Supercharged/issues/349) and [#364](https://github.com/Masterleeaus/Supercharged/issues/364).


## Product modes and shared AI workforce

- **AI Assistant (reactive):** responds to user requests, explains information and performs explicitly requested, permissioned actions.
- **AI Agent Teams (proactive):** pursue bounded user-approved goals, react to authorised events and coordinate specialist capabilities with checkpoints, approval, pause/stop and receipts.
- **Smart Tasks (automated):** run defined schedules, event triggers and deterministic workflows. AI is an optional narrow step, not the default execution engine.

All three modes use one shared runtime, policy engine, tool registry, connectors, context/knowledge, usage budgets, audit and execution pipeline. Do not create per-product or per-plugin AI runtimes.

### Five functional Agent Teams

1. Sales — leads, enquiries, qualification, customer acquisition, quote preparation and conversion.
2. Customer Service — reception, inbox, questions, support, complaints, callbacks and retention.
3. Growth — campaigns, promotions, social publishing, reviews, reputation and reactivation.
4. Operations — bookings, scheduling, dispatch, jobs, field teams, service delivery and coordination.
5. Finance Administration — quote/invoice administration, payment-status monitoring, expenses, reconciliation support and reporting.

The nine existing catalogue domains remain reusable capability/skill packs: Workspace & Customers; Scheduling & Enquiries; Quotes & Pricing; Invoices & Payments; Jobs & Operations; Marketing & Promotions; Social Media; Teams & Payroll; Finance. They are shared capabilities, not nine separate AI teams.

### One workspace, preserved domain authorities

The Supercharged workspace integrates Sorted's Business Management capabilities (customers, quotes, jobs, field execution, invoices, staff) and Scheduled's Scheduling & Dispatch plus Website & Lead Capture capabilities. This is a unified customer experience, not a big-bang repository merge. Domain APIs and data ownership remain explicit:
- Booking/calendar mutations -> Scheduled.
- Job, quote, invoice and field-work mutations -> Sorted.
- Learning and assessed competencies -> Skilled.
- Identity, company membership, entitlements and migration registry -> Central.
- AI orchestration, communications, Smart Tasks and workspace experience -> Supercharged.

No direct cross-product database writes, duplicate record authorities or dual booking writers. Use authenticated versioned APIs/events, idempotency, audit receipts and staged migration/rollback. Logto's database is never shared with Titan business data.

### Token and cost discipline

Prefer deterministic rules, event handlers and templates. Invoke AI only for ambiguity, classification, extraction, summarisation, drafting or bounded planning. Use compact structured context, persisted summaries, caching, deduplication, bounded output, model routing and per-task/company budgets. Do not run permanent agent swarms or unnecessary polling. Reserve usage before model execution and settle actual usage.