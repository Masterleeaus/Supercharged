# Titan Zero — AI workforce and communications architecture

This document defines the AI workforce architecture. Release status is determined by verified acceptance, not source presence.

## Product boundary and authority

Titan Zero is the unified business application at [titanzero.pro](https://titanzero.pro). [titanzero.io](https://titanzero.io) is the public website. Native identity, companies, roles, entitlements, audit, managed PostgreSQL and its migration registry are owned by the application. Front Desk remains an independent WordPress plugin with optional signed tenant-bound services. External connectors use encrypted company-scoped credentials distinct from login. One canonical writer per record; no duplicate business or model authority.

## AI operating model

- **AI Assistant (reactive):** responds to user requests and performs explicitly requested, permissioned work.
- **AI Agent Teams (proactive):** pursue bounded authorised goals and respond to subscribed events, with checkpoints, approvals, pause/stop and audit receipts.
- **Smart Tasks (automated):** execute defined schedules and event-triggered workflows. Deterministic logic runs first; AI is a narrow optional step for ambiguity, extraction, classification, summarisation or bounded planning.

All modes share one runtime, context/knowledge layer, policy engine, permissioned tool registry, connectors, usage budgets, approvals, audit and execution pipeline.

### Five functional Agent Teams

1. Sales — enquiry qualification, lead follow-up, quote preparation and pipeline support.
2. Customer Service — customer questions, booking assistance, status updates and escalation.
3. Growth — consent-safe campaigns, reviews, reputation and retention workflows.
4. Operations — scheduling, dispatch, job coordination, staff workflows and exceptions.
5. Finance Administration — invoice preparation, payment-status monitoring, reconciliation support and approval-routed finance administration.

Launch requires Sales, Operations and Finance Administration. Customer Service and Growth are deferred until post-MVP acceptance; see [MVP scope](MVP_SCOPE.md).

The nine reusable capability domains are shared skill/tool packs used by these teams. They are not nine separate products, agents or runtimes. Keep the exact catalogue aligned with approved product scope and verified release state.

## Agent execution contract

1. **Trigger:** inbound message, voice event, approved workflow, schedule or human instruction, with recorded origin and consent.
2. **Context:** verified Titan Zero identity, active company membership, roles, entitlements and bounded knowledge sources. Reject untrusted tenant IDs and prompt-injected tool instructions.
3. **Plan:** model output can classify, draft or recommend. A plan itself has no authority to mutate business records.
4. **Policy:** deterministic engine checks tool allowlist, schema, risk, company/object scope, consent, spend limits and human approval requirements.
5. **Execute:** approved tool calls a Titan Zero module through its typed internal contract; mutating calls carry idempotency keys.
6. **Receipt:** store outcome, correlation, redacted audit trail, retries and errors; communicate pending/failed/completed truthfully.
7. **Recover:** timeout, duplicate webhook, revoked authorization, human takeover and provider outage fail closed or reconcile safely.

## Customer communication requirements

- Unified inbox and conversation history with company scoping, participant identity, assignment and audit receipts.
- Consent and suppression for marketing; provider-specific call/SMS/email rules, opt-out and retention controls.
- Signed or strongly authenticated webhooks, raw-body validation where required, replay protection, URL allowlists for remote media and secret rotation.
- Voice tools cannot place calls, charge, reschedule or modify bookings without deterministic authorization and verified customer/company scope.
- Provider adapters must report real availability and failures; a configured adapter or UI alone does not establish end-to-end operation.

## Connector lifecycle

Discover manifest → verify licensing/provenance → register allowed capabilities → company-scoped OAuth/secret provisioning → test least-privilege API access → initial sync → incremental replay/idempotency → revocation and credential rotation → audit and deprovision. External systems may be synced where the customer owns them; Titan donor modules are internal Titan Zero capabilities, not third-party SaaS connectors.

## Validation matrix

| Area | Minimum evidence |
| --- | --- |
| Agent tools | Schema validation, allowlist, authorization, approval, idempotency and audit tests |
| Identity | Cross-company denial, revoked access, expired entitlements and service-audience checks |
| Voice | Real sandbox call/webhook, signature verification, replay and outage tests |
| Messaging | Consent, suppression, opt-out, delivery receipts and retry behaviour |
| Booking | Titan Zero booking authority, conflict and timeout recovery |
| Integrations | Per-company credential isolation, rotation, webhook replay and provider sandbox |
| Operations | Observability, rate/abuse controls, redaction, rollback and escalation |

## Token and cost discipline

Prefer deterministic rules, event handlers and templates. Invoke AI only where reasoning materially improves the result. Use compact structured context, persisted summaries, caching, deduplication, bounded output, model routing and per-task/company budgets. Do not run permanent agent swarms or unnecessary polling. Reserve usage before model execution and settle actual usage.

## Delivery records

- [#710 shared model runtime](https://github.com/Masterleeaus/Titan-Zero/issues/710)
- [#474 reactive Assistant](https://github.com/Masterleeaus/Titan-Zero/issues/474)
- [#489 five Agent Teams and nine capability domains](https://github.com/Masterleeaus/Titan-Zero/issues/489)
- [#613 Smart Tasks](https://github.com/Masterleeaus/Titan-Zero/issues/613)
- [#364 real permissioned tool handlers](https://github.com/Masterleeaus/Titan-Zero/issues/364)
- [#365 platform epic](https://github.com/Masterleeaus/Titan-Zero/issues/365)

A patch README, issue checklist, prompt, registry entry or passing static test is not proof that a production handler or provider integration is live. Track implementation and acceptance evidence in the owning issue.
