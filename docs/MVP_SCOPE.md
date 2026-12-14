# Supercharged MVP scope

**Decision date:** 14 December 2026  
**Authority:** Master roadmap [#615](https://github.com/Masterleeaus/Supercharged/issues/615)  
**Deferred work register:** [#637](https://github.com/Masterleeaus/Supercharged/issues/637)

## Product boundary

- **One application:** Supercharged.
- **Public website:** `titanzero.io`.
- **Platform/login:** `titanzero.pro`.
- **Sorted, Scheduled and Skilled:** donor source repositories only; migrate only capabilities required for this MVP.
- **Central and Logto:** not part of the target architecture. Supercharged owns native identity and tenancy.
- **Front Desk:** one WordPress plugin. Its Free local booking remains independent of Supercharged.

## MVP outcome

A service business can sign in to Supercharged, manage its customers and services, take a booking, turn it into a quote and job, assign staff, record completion, issue an invoice and track payment status — all in one tenant-safe workspace.

## In scope

1. **Platform foundation**
   - Native registration/login, email verification/recovery, secure sessions and logout.
   - Companies, memberships, basic roles/permissions and active-company switching.
   - Server-derived tenant context, company-scoped queries, PostgreSQL RLS, audit and internal service authentication.
   - Ordered, reviewed migrations, fresh-database bootstrap, rollback and two-company isolation tests.

2. **Business workflow**
   - Customer/contact/property records and a minimal service catalogue.
   - Availability and basic booking creation, confirmation, reschedule and cancellation.
   - Quote creation and approval/status tracking.
   - Job creation from an approved quote/booking, basic staff assignment and job status.
   - Completion notes/evidence and invoice creation with payment-status tracking.
   - One canonical record owner per entity; no dual writers or donor runtime dependency in the final path.

3. **Front Desk boundary**
   - Preserve disconnected Free local booking.
   - Implement only the minimal signed, tenant-bound pairing and booking handoff needed for connected mode.
   - Connected mode uses Supercharged as authority; disconnected mode uses the plugin's local authority.

4. **AI (small, non-blocking slice)**
   - A reactive, user-directed Assistant may provide help and draft/summarise within existing permissions.
   - It must not delay the core business workflow. If the safe minimum cannot be delivered independently, keep it disabled and ship the business workflow first.
   - No autonomous actions are required for MVP.

5. **Release safety**
   - CI, typecheck, functional/integration tests, security checks, tenant isolation, migration/recovery and staging verification.
   - Verify `titanzero.io` and `titanzero.pro` routing and authentication boundaries.

## Explicitly out of MVP

- Five proactive Agent Teams and nine capability domains.
- Smart Tasks, scheduled AI workflows, autonomous agents and always-on monitoring.
- Hosted AI voice receptionist, telephony, call recording, missed-call automation and provider failover.
- Customer chatbot builder, advanced RAG/knowledge ingestion, multilingual evaluation and human inbox.
- Campaigns, bulk outbound messaging, reviews, reactivation and attribution.
- General-purpose connector marketplace, broad OAuth provider catalogue, two-way sync and third-party field-service/accounting/calendar integrations.
- Skilled learning platform, courses, assessments and competency evidence.
- Website/page builder, advanced publishing, templates and marketing automation.
- Advanced analytics, optimisation and non-release-blocking repository cleanup.

Track these in [#637](https://github.com/Masterleeaus/Supercharged/issues/637). They must not remain P0 or block MVP.

## Release acceptance

- A user can register/sign in, recover access and use only companies they belong to.
- Two-company negative tests prove no cross-tenant reads, writes, background jobs or connector access.
- The end-to-end business flow passes: customer → service → booking → quote → job → staff assignment → completion → invoice → payment status.
- Booking creation and key transitions are concurrency-safe and idempotent.
- Front Desk Free local booking still works with Supercharged unavailable; connected pairing rejects replay and wrong-tenant requests.
- A fresh disposable PostgreSQL database can bootstrap and migrate cleanly; rollback/recovery procedures are tested.
- No production auth, business workflow or schema migration depends on Central/Logto.
- No feature is called live based only on a UI, stub, issue, README or unverified PR.

## Workstream owners

- Auth and tenancy: #471, #194, #195 (membership requirements consolidated into #471).
- Database/schema/tenant enforcement: #51 and #250–#254.
- Unified workspace and core workflow: #614, #629, #630.
- Front Desk contract: #477.
- Central/Logto dependency retirement: #632.
- Minimal reactive Assistant: reduced MVP slice of #474.
- CI/release and coordinated execution: #473, #636.
- All deferred work: #637.
