# Titan Zero — technical MVP scope

**Decision date:** 18 December 2026  
**Authority:** Master roadmap [#615](https://github.com/Masterleeaus/Titan-Zero/issues/615)  
**Deferred work register:** [#637](https://github.com/Masterleeaus/Titan-Zero/issues/637)

The [final product architecture](FINAL_PRODUCT_ARCHITECTURE.md) governs the commercial flagship. Technical MVP, standalone Free plugin certification and paid flagship are separate release gates. Free has zero Titan-hosted processing; paid AI and optional communications use customer-owned credentials and direct billing, no bundled consumption.

## Product boundary

- **One application:** Titan Zero.
- **Public website:** `titanzero.io`.
- **Platform/login:** `titanzero.pro`.
- **Sorted, Scheduled and Skilled:** donor source repositories only; migrate only capabilities required for this MVP.
- **Central and Logto:** not part of the target architecture. Titan Zero owns native identity and tenancy.
- **Scheduling & Enquiries Manager:** one WordPress plugin. Its Free local booking remains independent of Titan Zero.

## Architecture directive

[Unified intelligence architecture](UNIFIED_INTELLIGENCE_ARCHITECTURE.md) governs selective reuse of the owner-authored Decision and Interaction Engines. One native TypeScript application and canonical execution authority. Deterministic first, AI only when needed. #735–#737 own the shared foundation, context routing and measurement; #738 advanced learning is deferred.

## MVP outcome

A service business can sign in to Titan Zero, manage its customers and services, take a booking, turn it into a quote and job, assign staff, record completion, issue an invoice and track payment status — all in one tenant-safe workspace.

## In scope

1. **Platform foundation**
   - Plug-and-play first-company onboarding in 2–3 business screens after authentication (#733), industry-aware editable defaults, no mandatory integrations or AI key.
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

3. **Scheduling & Enquiries Manager boundary**
   - Preserve disconnected Free local booking.
   - Implement only the minimal signed, tenant-bound pairing and booking handoff needed for connected mode.
   - Connected mode uses Titan Zero as authority; disconnected mode uses the plugin's local authority.

4. **AI (added to MVP on 14 December 2026)**
   - One customer-funded BYOK connected model behind the shared workforce runtime, with paid entitlement, per-company budgets, redaction and graceful unavailability (#710).
   - A reactive, user-directed Assistant that helps, drafts and summarises within the user's existing permissions (#474).
   - Smart Tasks with shared storage, approvals, simple outcome settings and AI-assisted free-text additions (#613/#732). Three original templates (booking reminder, quote follow-up, overdue invoice reminder) plus safe Job Completion core (#722); optional missing dependencies remain disabled. No visual workflow editor.
   - Three Agent Teams working on core workflow records: Sales, Operations and Finance Administration (#489).
   - External communications stay drafts unless an approval or consent policy allows sending; sensitive or irreversible actions need human approval.
   - If the model is unavailable, the core business workflow keeps working.

5. **Paid plans and subscription checkout (moved into MVP on 18 December 2026, #707)**
   - A business owner buys the Assistant or Agent Teams plan for their business through the existing Stripe checkout on the Billing page, renewing monthly. Only the owner can buy, and the subscription belongs to that business.
   - Paid AI follows the subscription: on when paid, kept through a renewal, paused on a failed payment, off when cancelled. Tier, admission and usage limits are #1089.
   - A Scheduling & Enquiries Manager site paired to the business gets the same plan for its paid AI (#477, Front Desk #571). The plugin takes no payment itself.
   - The admin manual plan switch stays as a fallback. Live payment keys are set on the server, never in the repository.

6. **Release safety**
   - CI, typecheck, functional/integration tests, security checks, tenant isolation, migration/recovery and staging verification.
   - Verify `titanzero.io` and `titanzero.pro` routing and authentication boundaries.

## Explicitly out of MVP

- The Growth and Customer Service Agent Teams, and capability domains the three MVP teams do not use.
- Grouped Smart Task extensions #720/#721/#723/#724 beyond the three original templates and safe Job Completion core, advanced workflow editors, unverified timesheet/provider integrations, adaptive learning/watches #738, autonomous agents acting without approval, and always-on monitoring.
- Hosted AI voice receptionist, telephony, call recording, missed-call automation and provider failover are commercial flagship extensions, not technical MVP blockers.
- Customer chatbot builder, advanced RAG/knowledge ingestion, multilingual evaluation and human inbox.
- Campaigns, bulk outbound messaging, reviews, reactivation and attribution.
- General-purpose connector marketplace, broad OAuth provider catalogue, two-way sync and third-party field-service/accounting/calendar integrations.
- Skilled learning platform, courses, assessments and competency evidence.
- Website/page builder, advanced publishing, templates and marketing automation.
- Advanced analytics, optimisation and non-release-blocking repository cleanup.

Track these in [#637](https://github.com/Masterleeaus/Titan-Zero/issues/637). They must not remain P0 or block MVP.

## Release acceptance

- Verify #733 first-company defaults with real canonical services/calendar, no manual seeding, and #732 inline custom task settings, including provider outage and unsupported actions.

- A user can register/sign in, recover access and use only companies they belong to.
- Two-company negative tests prove no cross-tenant reads, writes, background jobs or connector access.
- The end-to-end business flow passes: customer → service → booking → quote → job → staff assignment → completion → invoice → payment status.
- Booking creation and key transitions are concurrency-safe and idempotent.
- Front Desk Free local booking still works with Titan Zero unavailable; connected pairing rejects replay and wrong-tenant requests.
- A fresh disposable PostgreSQL database can bootstrap and migrate cleanly; rollback/recovery procedures are tested.
- No production auth, business workflow or schema migration depends on Central/Logto.
- The Assistant, four launch Smart Task outcomes and Sales, Operations and Finance Administration teams operate on real records; supported deterministic paths prove zero model calls and core business works without a provider. Exercise bounded real-model fallback, budgets, approvals, two-company denial and #732/#733 onboarding/settings on staging; #737 records measured evidence.
- In Stripe test mode on staging, an owner buys, renews, misses a payment on and cancels the Assistant and Agent Teams plans, and paid AI in the app and on a paired plugin site turns on and off with each; a non-owner cannot buy.
- No feature is called live based only on a UI, stub, issue, README or unverified PR.

## Workstream owners

- Auth and tenancy: #471, #194, #195 (membership requirements consolidated into #471).
- Database/schema/tenant enforcement: #51 and #250–#254.
- Unified workspace and core workflow: #614, #629, #630.
- Front Desk contract: #477.
- Central/Logto dependency retirement: #632.
- Paid plans and subscription checkout: #707 (admission and limits #1089).
- AI: #735 intelligence contracts, #736 deterministic routing, #737 benchmarks, model #710, Assistant #474, Smart Tasks #613/#722/#732, teams #489; plug-and-play onboarding #733.
- CI/release and coordinated execution: #473, #636.
- All deferred work: #637.
