## Definitive Titan Zero product direction — 14 December 2026

> SUPERCHARGED IS THE ONLY TITAN ZERO BUSINESS APPLICATION. The canonical public website is https://titanzero.io; the canonical platform entry point is https://titanzero.pro. Sorted, Scheduled and Skilled are donor repositories whose required capabilities are to become modular domains inside Supercharged. Central/Logto is being retired; Supercharged owns native authentication, company membership, permissions, subscriptions and platform orchestration. External services use Supercharged connector OAuth and credential vaults, not Logto. Front Desk remains the WordPress plugin and retains standalone Free local booking. This direction supersedes any older multi-app, Central/Logto, separate-product or shared-identity-provider language below. Master roadmap: https://github.com/Masterleeaus/Supercharged/issues/615.

---

# SuperchargedAt.Work — communications, AI workforce and business connectors

**Repository:** `Masterleeaus/Supercharged` · **Document review:** 18 November 2026 · **Package:** `agentlabs` (legacy internal identifier, retained for compatibility)

Supercharged is Titan Zero's **unified customer-facing business workspace and AI workforce platform**. It brings communications, marketing, customer engagement, business management, scheduling/dispatch and AI workflows into one coherent application. Sorted and Scheduled capabilities are integrated behind their domain contracts; their existing repositories and authoritative records remain in place until separately verified migration/cutover acceptance. Skilled remains the specialist learning and verified-competency domain, integrated where useful.

**Readiness:** large inherited and new source surface, with implementation and verification at different stages. The existence of a UI, route, dependency, agent definition or provider adapter **does not certify a working end-to-end capability**. Confirm the actual module, tests, tenant isolation, consent and provider credentials before promoting a feature as released. See [STATUS.md](STATUS.md), [current issues](https://github.com/Masterleeaus/Supercharged/issues?q=is%3Aissue+is%3Aopen) and [#317](https://github.com/Masterleeaus/Supercharged/issues/317).

## Product scope and user outcomes

| Capability family | Responsibility / desired outcome | Open acceptance |
| --- | --- | --- |
| Inbox and customer conversations | Consolidated human messages, replies, assignment, history and audit receipts | [#22](https://github.com/Masterleeaus/Supercharged/issues/22), [#337](https://github.com/Masterleeaus/Supercharged/issues/337) |
| AI Assistant, five Agent Teams and Smart Tasks | Reactive Assistant, proactive goal-driven teams and deterministic event/schedule automation on one shared runtime | [#474](https://github.com/Masterleeaus/Supercharged/issues/474), [#489](https://github.com/Masterleeaus/Supercharged/issues/489), [#613](https://github.com/Masterleeaus/Supercharged/issues/613) |
| Unified business workspace | One customer-facing workspace integrating Sorted business-management and Scheduled scheduling/site-building capabilities without duplicate domain authorities | [#614](https://github.com/Masterleeaus/Supercharged/issues/614) |
| Voice and messaging | Plivo/Twilio/ElevenLabs/OpenAI provider adapters, calls, missed-call follow-up and consent-safe SMS/email | [#319](https://github.com/Masterleeaus/Supercharged/issues/319), [#328](https://github.com/Masterleeaus/Supercharged/issues/328), [#338](https://github.com/Masterleeaus/Supercharged/issues/338) |
| Campaigns and marketing | Lead qualification, reactivation, review invitations, follow-up, contact suppression and attribution | [#336](https://github.com/Masterleeaus/Supercharged/issues/336), [#360](https://github.com/Masterleeaus/Supercharged/issues/360), [#361](https://github.com/Masterleeaus/Supercharged/issues/361) |
| Customer chatbot mode | A tenant-grounded **Synced** customer-chatbot builder mode, sharing the existing agent/knowledge architecture rather than a duplicate engine | [#48](https://github.com/Masterleeaus/Supercharged/issues/48), [#335](https://github.com/Masterleeaus/Supercharged/issues/335) |
| Connector framework | Manifest registry, SDK, per-company OAuth/credential vault, sync/replay, calendar, payments, field-service and messaging integration | [#349](https://github.com/Masterleeaus/Supercharged/issues/349)–[#359](https://github.com/Masterleeaus/Supercharged/issues/359) |
| Governance and execution | Real, schema-validated tool handlers with declared risk, consent, company scope, idempotency and human approval | [#364](https://github.com/Masterleeaus/Supercharged/issues/364), [#365](https://github.com/Masterleeaus/Supercharged/issues/365) |

**Database invariant:** Logto retains its own PostgreSQL database. Central and Titan applications target one separate shared application PostgreSQL database, with per-service least-privilege credentials and Central's single ordered migration authority (Central ADR-009/010). This is a target contract, not proof that every application has completed migration or cutover.

**Workspace invariant:** one customer-facing Supercharged workspace does not mean one monolithic codebase or unrestricted shared-table writes. Preserve one authoritative writer per domain and use authenticated, versioned APIs/events with idempotency and audit for cross-domain handoffs. Do not retire Sorted or Scheduled until each capability has passed migration, data reconciliation, two-company isolation, rollback and staging acceptance.

**AI product invariant:** Assistant is reactive; Agent Teams are proactive and goal-driven; Smart Tasks are defined event/schedule workflows that run deterministic logic first and call AI only when needed. Five functional teams (Sales, Customer Service, Growth, Operations, Finance Administration) use nine reusable capability domains. No nine independent AI implementations and no always-running agent swarm.

The 2026-11-17 connector and VoltAgent issue groups represent **plans and PR branches**, not a complete production connector store or agent runtime. Reconcile donor-source terms and approved licensing before redistributing any imported agent framework.

## System boundaries

- **Logto:** the canonical identity provider, with its own isolated PostgreSQL database. No Titan application connects to Logto's database.
- **Central (Logto-backed):** the identity and control plane for OIDC, canonical company/membership context, entitlements and product permissions/contracts, plus migration governance for the separate shared application PostgreSQL database. Central is not another customer-facing business workspace.
- **Supercharged:** the unified customer-facing application/workspace, AI Assistant, five Agent Teams, Smart Tasks, communications, connector orchestration and cross-domain workflow coordination.
- **Sorted capability:** customers, jobs, quotes, field execution, staff and invoicing. Integrate its workflows into Supercharged; Sorted remains the authoritative domain writer until a tested migration changes ownership.
- **Scheduled capability:** bookings, calendar, availability, dispatch scheduling and website/page-building. Integrate its workflows into Supercharged; Scheduled remains the authoritative booking writer until a tested migration changes ownership.
- **Skilled:** course publication, learning, assessments and verified competencies. Integrate authorised views/workflows; Skilled remains the authority for assessed outcomes.
- **Front Desk:** the single WordPress plugin remains standalone-capable for local Free booking and uses signed, tenant-bound Supercharged services only in integrated hosted mode.
- **Scheduling & Enquiries Manager:** the **single WordPress plugin** that continues deterministic local Free booking; hosted AI Assistant and Agent Team upgrade in that plugin's own admin. Supercharged provides hosted communications/agent capabilities only when the signed tenant-scoped contract and consent exist. **No separate Front Desk Pro installation.**

[Central ADR-009](https://github.com/Masterleeaus/Central/blob/main/TITAN_ARCHITECTURE_DECISIONS.md) mandates the **target** of one physical PostgreSQL database, distinct least-privilege product identities and one ordered migration ledger. Existing Drizzle migrations and standalone assumptions must be reconciled, not indiscriminately pushed to a shared production database. [#51](https://github.com/Masterleeaus/Supercharged/issues/51), [#127](https://github.com/Masterleeaus/Supercharged/issues/127), [#253](https://github.com/Masterleeaus/Supercharged/issues/253) and [Central #140](https://github.com/Masterleeaus/Central/issues/140) track this acceptance.

## Architecture and code map

| Path | What to inspect |
| --- | --- |
| `server/` | Express API, plugin loader, auth, communications providers, messaging/inbox, AI and booking-tool adapters |
| `server/plugins/` | Plugin manifest and loading/enablement safeguards |
| `server/engines/` | Voice/telephony engines, provider adapters and reusable engine contracts |
| `server/modules/` | Feature modules, customer widgets, chatbot and workflow ownership |
| `client/` | React/Vite application, tenant/admin and agent UI |
| `shared/` | Shared Drizzle schema, types and domain contracts |
| `migrations/` | Existing migration chain; coordinate with Central before integrated deployment |
| `tests/`, `scripts/` | Security, routing, typecheck, fresh-database and provider sandbox harnesses |
| `docs/`, `source/`, `vendor/` | Operational guidance and preserved upstream/donor material; inspect licence notices |

Internal `agentlabs`, historical provider names and compatibility identifiers may remain until an evidenced migration. Do not strip copyright/CodeCanyon/third-party notice files as a refactor shortcut; review [#395](https://github.com/Masterleeaus/Supercharged/issues/395) and open licensing PRs.

## Local developer commands

The root manifest requires **Node.js 22.13+**. Run only with a configured **disposable** PostgreSQL and appropriately isolated test credentials.

```bash
npm ci
npm run dev
npm run build
npm run lint
npm run check
npm run typecheck:strict
npm test
# Run only on an explicitly disposable, configured database:
npm run boot:check
```

`npm run db:migrate` invokes the safe migration runner; `npm run db:push` exists for compatibility but **must not be used as an unreviewed shared-production schema update**. For production, inspect [INSTALLATION.md](INSTALLATION.md) and the actual migration/CI acceptance first. Secrets belong in approved secret storage; never place provider keys, signed webhook credentials or live tokens in repo docs, workflow YAML, URL paths or query strings.

## Security and delivery gates

1. **[CI reconciliation #317](https://github.com/Masterleeaus/Supercharged/issues/317)** / [#398](https://github.com/Masterleeaus/Supercharged/issues/398): reconcile overlapping PRs, TypeScript strictness, boot migration failures, genuine full `npm test` failures, fresh PostgreSQL and tenant RLS before merging.
2. **[Route-auth #320](https://github.com/Masterleeaus/Supercharged/issues/320):** inventory every public/protected route, prove guards, scopes and abuse controls; never bulk-allowlist routes just to satisfy tests.
3. **[Webhook secrets #343](https://github.com/Masterleeaus/Supercharged/issues/343)** / [#2](https://github.com/Masterleeaus/Supercharged/issues/2) / [#3](https://github.com/Masterleeaus/Supercharged/issues/3): remove secret-bearing URLs/archives, rotate exposed live secrets if applicable, require signed fresh replay-safe deliveries and verified SMTP TLS.
4. **[Voice routing #319](https://github.com/Masterleeaus/Supercharged/issues/319)** / [#338](https://github.com/Masterleeaus/Supercharged/issues/338): static route-order contracts exist, but provider authentication, real callback dispatch and consent/failover scenarios remain operational tests.
5. **[Widget trust #324](https://github.com/Masterleeaus/Supercharged/issues/324):** origin allowlists are embedding controls, not cryptographic caller identity; enforce tenant-safe signed sessions, budgets, correct auth and negative cases.
6. **[Agent tools #364](https://github.com/Masterleeaus/Supercharged/issues/364)** and [#318](https://github.com/Masterleeaus/Supercharged/issues/318): no placeholder handler can count as an executable production agent; test approvals, denial, retries, receipts and tenant boundaries.

A small dedicated [security source-contract workflow](.github/workflows/security-source-contracts.yml) tests plugin enablement, scoped knowledge search and Plivo route order. **Passing those static checks does not override the failing full PR checks.** Full migration and provider tests are separate release gates.

## Roadmap and issue policy

Current integrated delivery is tracked in [Central integration #471](https://github.com/Masterleeaus/Supercharged/issues/471), [shared runtime #474](https://github.com/Masterleeaus/Supercharged/issues/474), [connectors #476](https://github.com/Masterleeaus/Supercharged/issues/476), [Front Desk and any-platform connector #477](https://github.com/Masterleeaus/Supercharged/issues/477), [five Agent Teams and nine capability domains #489](https://github.com/Masterleeaus/Supercharged/issues/489), [Smart Tasks #613](https://github.com/Masterleeaus/Supercharged/issues/613), and [unified business workspace #614](https://github.com/Masterleeaus/Supercharged/issues/614). These are implementation plans, not release claims. The website catalogue at [plugins/index.html](https://github.com/Masterleeaus/Titan-zero-website/blob/main/plugins/index.html) is the source inventory; eight plugins are marked planned. Every open issue should decompose into actionable Markdown tasks. Check `[x]` only when source and appropriate tests prove completion. Close duplicates only after transferring distinct unfinished acceptance to an authoritative open issue. **Deployment, licensed redistribution and hosted service availability have not been certified by this README.**

## Find every README and developer guide

- **[Titan Central login and Front Desk setup](README_CENTRAL_LOGIN.md)** — every Logto, Central, server and WordPress step to sign in with Central and connect Front Desk.
- **[Complete README directory](docs/README_DIRECTORY.md)** — direct links to every README-style file in this repository, including component, test, vendor and historical documentation.
- **[Unified workspace architecture](docs/UNIFIED_WORKSPACE_ARCHITECTURE.md)** — approved target for consolidating Sorted and Scheduled capabilities into one Supercharged workspace while preserving domain authority.
- **[Documentation index](docs/README.md)** — curated entry point to the main technical guides and developer workflows.
- **[Seven-repository platform map](https://github.com/Masterleeaus/Central/blob/main/docs/PLATFORM_MAP.md)** — cross-product architecture, ownership and integration boundaries.
