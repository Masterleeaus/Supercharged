# Titan AI Workforce — Canonical Tenant Isolation Rules

**Status:** FROZEN CANONICAL TENANCY MODEL  
**Scope:** Step 03 — Define Tenant Isolation Rules  
**Canonical business boundary:** `company_id`

## 1. Canonical Decision

For every company-scoped operation below Titan God Mode, `company_id` is the **sole canonical business/tenant authority boundary**.

No other field may independently determine:
- authorization;
- data access;
- row ownership;
- API scope;
- projection scope;
- queue execution scope;
- workflow scope;
- AI workforce scope;
- integration scope;
- offline scope;
- audit scope;
- mutation authority.

Legacy identifiers such as:
- `tenant_id`
- `tenant_company_id`
- `organisation_id`
- `organization_id`
- `account_id`
- `business_id`
- legacy team/company aliases
- host-specific tenant keys

may exist only as compatibility inputs at explicitly controlled adapter boundaries.

They must never become a second tenant authority.

---

## 2. Canonical Boundary Rule

The canonical rule is:

`trusted identity/context -> resolve company_id -> authorize -> access/project/execute`

Never:

`request legacy_tenant_id -> trust it -> authorize`

Any incoming legacy tenant identifier must be:
1. treated as untrusted compatibility input;
2. resolved through trusted server-side mapping;
3. normalized to exactly one canonical `company_id`;
4. rejected if ambiguous, unknown, cross-company or inconsistent;
5. discarded as an authority signal after normalization.

---

## 3. Titan God Mode Exception

Titan God Mode is not tenant-scoped.

However, any Titan God Mode action that touches a company must explicitly resolve a **target `company_id`**.

Cross-company control-plane access must be:
- intentional;
- scoped;
- purpose-bound;
- auditable;
- non-ambient.

Titan God Mode must not rely on legacy tenant identifiers for target selection.

---

## 4. Identity and Session Rules

Every company-scoped authenticated session must resolve:
- `actor_id`
- `actor_type`
- `company_id`
- role/membership
- permissions
- entitlements
- surface/context

A user associated with multiple companies must switch/select company context explicitly or through deterministic trusted routing.

Never infer current company from:
- last row accessed;
- arbitrary request payload;
- browser tab URL parameter alone;
- customer-supplied ID;
- AI-generated text;
- unverified integration metadata.

Session caches must include `company_id` in their cache key where company state is involved.

---

## 5. Authorization Rules

Every company-scoped authorization decision must include trusted `company_id`.

Authorization must fail closed if:
- `company_id` is missing;
- company membership is unresolved;
- legacy tenant value does not map uniquely;
- requested object belongs to another company;
- route-model binding resolves an object outside the current company;
- background execution loses company context.

Permission evaluation must not be global merely because a role name matches.

Example:

`company.admin` in Company A does not confer any authority in Company B.

---

## 6. Persistence Rules

All company-owned durable records must carry canonical `company_id` unless the record is truly global/platform-level.

Examples:
- customers;
- leads/opportunities;
- quotes;
- bookings;
- jobs/work orders;
- invoices;
- payments;
- staff;
- workforce members;
- workforce tasks;
- knowledge records;
- company policies;
- integrations;
- schedules;
- deployment state;
- evidence;
- receipts;
- audit records;
- offline queues.

Foreign keys and unique constraints must preserve company isolation where appropriate.

Composite uniqueness should generally include `company_id` when uniqueness is company-relative.

---

## 7. Query and Repository Rules

All company-scoped repositories/services must require `company_id` or a trusted `CompanyContext`.

Forbidden patterns:
- unscoped `Model::find($id)` for company-owned records;
- query by legacy tenant identifier as authority;
- global search returning mixed-company rows then filtering only in UI;
- trusting model IDs without company check;
- cross-company joins without explicit privileged control-plane scope.

Preferred pattern:

`repository.get(company_id, resource_id)`

not:

`repository.get(resource_id)`

when resource IDs are not globally authority-safe.

---

## 8. API Rules

Every company-scoped API request must resolve `company_id` server-side.

Client-supplied `company_id` may be treated as a requested target/context but never as proof of authority.

If both canonical and legacy identifiers are supplied:
- resolve trusted actor context;
- normalize legacy value;
- verify it matches the canonical target;
- reject on mismatch.

Never silently prefer a legacy tenant ID over trusted `company_id`.

---

## 9. Projection Rules

Every projection to:
- Titan Zero;
- Titan Go;
- Titan Hub;
- Titan Workforce;
- browser runtime;
- WhatsApp/channel adapters;
- Shopify/commerce adapters;
- reporting;
- notifications

must be generated from company-scoped source data using trusted `company_id`.

A projection must never combine data from multiple companies unless:
- the actor is Titan God Mode or an explicitly authorised platform control-plane role;
- the aggregation is intentional;
- company provenance is preserved;
- output permissions permit it.

---

## 10. AI Workforce Rules

Every AI Workforce member, task, mission, handoff, routine, council, staffing proposal and capability binding must resolve canonical `company_id` when operating for a client business.

AI-generated text cannot:
- establish company context;
- override company context;
- switch tenants;
- supply authoritative tenant identifiers.

Role capability execution must inherit `company_id` from trusted Workforce context.

Cross-company handoffs are forbidden.

---

## 11. Queue and Background Job Rules

Every company-scoped queued job must persist:
- `company_id`
- actor/service identity
- capability/action
- trace/correlation identifiers
- idempotency key where relevant

Workers must restore `company_id` before:
- loading company data;
- calling providers;
- evaluating permissions;
- executing commands.

If company context cannot be restored, the job must fail closed and move to recoverable/error handling.

---

## 12. Scheduler and Proactive Work Rules

Scheduled/proactive routines must be partitioned by `company_id`.

Global scheduler discovery may enumerate companies, but each resulting work item must execute in a single explicit company context.

No scheduler callback may operate on "current tenant" ambient state.

---

## 13. Offline and Local-First Rules

Offline queue items must carry canonical `company_id`.

Required fields include:
- actor;
- company_id;
- capability;
- action;
- idempotency;
- created_at;
- local state;
- conflict state;
- evidence refs where relevant.

On reconnect:
- revalidate company membership;
- revalidate permission;
- revalidate object ownership;
- reject stale/mismatched company state.

Offline mode may reduce authority but never broaden company access.

---

## 14. Browser Runtime Rules

Browser runtime/tab/conversation state must bind company context explicitly.

A browser tab, URL, domain or conversation identity is not itself the canonical tenant boundary.

Chrome/Firefox adapters must:
- carry company context from trusted Titan session state;
- prevent tab bleed between companies;
- prevent cached conversation context from being reused across companies;
- reject legacy tenant mismatch;
- include company context in orchestration/diagnostics.

---

## 15. Channel Adapter Rules

WhatsApp, SMS, email, voice, webchat and social adapters must map external channel identities to a trusted company context.

Phone number, inbox, page ID, store ID or external account ID may help route to a company but remains an integration mapping, not a second canonical tenant boundary.

All channel-triggered business actions must execute with resolved `company_id`.

---

## 16. Commerce / Shopify Rules

External commerce identifiers such as:
- Shopify shop domain;
- store ID;
- merchant ID;
- marketplace seller ID

must map through integration configuration to canonical `company_id`.

They never replace `company_id`.

Orders, customers, products, inventory projections and workflows must preserve company ownership through canonical context.

---

## 17. Integration Rules

Every integration instance must belong to:
- a specific `company_id`; or
- an explicitly global platform scope.

Company integrations must not share credentials/state across companies unless the external provider account itself is intentionally shared and Titan's mapping still preserves per-company authorization.

Integration webhooks must:
1. identify integration instance;
2. resolve canonical company_id;
3. verify signature/authenticity;
4. process only within that company.

---

## 18. Knowledge Rules

Company-specific knowledge must carry `company_id`.

Global knowledge may be platform-scoped.

Knowledge retrieval must never leak:
- SOPs;
- pricing;
- customer info;
- internal policy;
- evidence;
- workforce history

across company boundaries.

Shared templates must be copied/projected or referenced through a global template authority without becoming mixed-company mutable state.

---

## 19. Evidence, Receipt and Audit Rules

Every company-scoped consequential action must record `company_id` in:
- evidence references;
- execution receipts;
- audit records;
- Rewind references;
- signals/events;
- outcome records.

Cross-company audit queries require explicitly privileged control-plane authority.

---

## 20. Caching Rules

Caches containing company-scoped data must key by `company_id`.

Forbidden:
- `customer:{id}` if IDs can collide or authority context matters.

Preferred:
- `company:{company_id}:customer:{id}`

Global caches must contain only global data.

---

## 21. Search and Indexing Rules

Search indexes, vector stores and analytics stores containing company data must preserve `company_id` metadata and enforce it at query time.

Never rely only on post-filtering in presentation code.

Cross-company embeddings or analytics must be:
- anonymised/aggregated where appropriate;
- explicitly authorised;
- separated from company operational retrieval.

---

## 22. Files and Object Storage Rules

Company-owned files must resolve to canonical `company_id`.

Storage paths/metadata should preserve company ownership.

Signed URLs must be generated only after company authorization.

A filename, folder name or bucket prefix alone is not proof of tenant authority.

---

## 23. Event and Signal Rules

All company-scoped events must carry canonical `company_id`.

Legacy tenant identifiers may appear only as compatibility metadata and must not be consumed as authority by downstream subscribers.

Consumers must reject:
- missing company_id for company events;
- conflicting legacy mapping;
- cross-company correlation that violates policy.

---

## 24. Revenue Journey Rule

`revenue_journey_id` is always scoped by `company_id`.

No revenue journey may correlate lead → opportunity → quote → booking → job → invoice → payment across company boundaries.

Journey reconstruction cannot establish company authority after the fact.

---

## 25. Compatibility Normalization Contract

Canonical function concept:

`normalizeTenantContext(input, trusted_context) -> company_id`

Rules:
- if trusted `company_id` exists, legacy values must match it;
- if only legacy value exists at an approved adapter edge, map it using trusted server-side mapping;
- if mapping is 0 results: reject;
- if mapping is >1 results: reject;
- if canonical and legacy disagree: reject;
- return only canonical `company_id`;
- never propagate legacy identifier as an independent authorization key.

---

## 26. Migration Rules

Legacy schemas may be migrated incrementally, but compatibility must never create dual authority.

Migration pattern:
1. add/populate `company_id`;
2. verify deterministic mapping;
3. update authorization/query paths to canonical company_id;
4. retain legacy column only for compatibility if needed;
5. prevent new writes from treating legacy field as authoritative;
6. remove legacy field when evidence shows no remaining dependency.

---

## 27. Testing Requirements

Required negative tests include:
- cross-company IDOR;
- route-model binding bleed;
- queue job losing company context;
- scheduler cross-company execution;
- legacy tenant mismatch;
- browser tab company bleed;
- offline replay into wrong company;
- webhook mapped to wrong company;
- cache key collision;
- search/index leakage;
- AI prompt attempting tenant switch;
- integration credential reuse;
- customer portal cross-company access;
- AI Workforce handoff across companies;
- service account accessing multiple companies without explicit scope.

---

## 28. Forbidden Dual-Tenant Patterns

The following are explicitly forbidden as canonical architecture:
- `company_id` and `tenant_company_id` both independently checked;
- `tenant_id` controlling DB scope while `company_id` controls UI;
- one PWA using company_id while another uses tenant_id;
- background jobs using tenant_company_id only;
- integrations using store/account ID as Titan tenant authority;
- CRM using one tenant boundary and Workforce another;
- compatibility adapters writing a second tenancy field as an independent source of truth.

---

## 29. Canonical Invariants

1. `company_id` is the only canonical company boundary.
2. Legacy tenant IDs are compatibility inputs only.
3. Normalize before authorization.
4. Normalize before data access.
5. Normalize before projection.
6. Normalize before execution.
7. Normalize before queue dispatch.
8. Normalize before offline replay.
9. Normalize before integration/webhook processing.
10. No cross-company AI Workforce work.
11. No cross-company customer projection.
12. No ambient "current tenant" authority without trusted context.
13. Titan God Mode cross-company operations still target explicit `company_id`.
14. All consequential receipts/audit records preserve `company_id`.
15. Mismatch or ambiguity fails closed.

---

## 30. Freeze

This Step 03 tenancy model supersedes older Titan documentation that treated `tenant_id`, `tenant_company_id` or another identifier as the canonical business boundary.

From this point forward:

# `company_id` is the sole canonical business boundary everywhere below Titan God Mode.
