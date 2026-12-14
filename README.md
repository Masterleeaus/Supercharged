> **Architecture decision — 14 December 2026:** Supercharged is the only Titan Zero business application. This README and its linked issues are governed by master roadmap #615. Any retained references to Central/Logto, Synced as a separate product, or Sorted/Scheduled/Skilled as permanent service authorities are historical and superseded.

## Definitive Titan Zero product direction — 14 December 2026

> SUPERCHARGED IS THE ONLY TITAN ZERO BUSINESS APPLICATION. The canonical public website is https://titanzero.io; the canonical platform entry point is https://titanzero.pro. Sorted, Scheduled and Skilled are donor repositories whose required capabilities are to become modular domains inside Supercharged. Central/Logto is being retired; Supercharged owns native authentication, company membership, permissions, subscriptions and platform orchestration. External services use Supercharged connector OAuth and credential vaults, not Logto. Front Desk remains the WordPress plugin and retains standalone Free local booking. This direction supersedes any older multi-app, Central/Logto, separate-product or shared-identity-provider language below. Master roadmap: https://github.com/Masterleeaus/Supercharged/issues/615.

---

# Supercharged — the unified Titan Zero business platform

**Repository:** `Masterleeaus/Supercharged` · **Document review:** 18 November 2026 · **Package:** `agentlabs` (legacy internal identifier, retained for compatibility)

Supercharged is Titan Zero's **unified customer-facing business workspace and AI workforce platform**. It brings communications, marketing, customer engagement, business management, scheduling/dispatch and AI workflows into one coherent application. Sorted, Scheduled and Skilled are donor repositories only; their required capabilities are being consolidated into Supercharged modules. Any remaining donor API or data authority is a temporary migration bridge, not a separate product or permanent target. Supercharged becomes the target source of truth after verified migration and cutover.

**Readiness:** large inherited and new source surface, with implementation and verification at different stages. The existence of a UI, route, dependency, agent definition or provider adapter **does not certify a working end-to-end capability**. Confirm the actual module, tests, tenant isolation, consent and provider credentials before promoting a feature as released. See [STATUS.md](STATUS.md), [current issues](https://github.com/Masterleeaus/Supercharged/issues?q=is%3Aissue+is%3Aopen) and [#473 release/CI governance](https://github.com/Masterleeaus/Supercharged/issues/473).

## Product scope and user outcomes

| Capability family | Responsibility / desired outcome | Open acceptance |
| --- | --- | --- |
| Inbox and customer conversations | Consolidated human messages, replies, assignment, history and audit receipts | [#22](https://github.com/Masterleeaus/Supercharged/issues/22), [#337](https://github.com/Masterleeaus/Supercharged/issues/337) |
| AI Assistant, five Agent Teams and Smart Tasks | Reactive Assistant, proactive goal-driven teams and deterministic event/schedule automation on one shared runtime | [#474](https://github.com/Masterleeaus/Supercharged/issues/474), [#489](https://github.com/Masterleeaus/Supercharged/issues/489), [#613](https://github.com/Masterleeaus/Supercharged/issues/613) |
| Unified business workspace | One customer-facing workspace integrating Sorted business-management and Scheduled scheduling/site-building capabilities without duplicate domain authorities | [#614](https://github.com/Masterleeaus/Supercharged/issues/614) |
| Voice and messaging | Plivo/Twilio/ElevenLabs/OpenAI provider adapters, calls, missed-call follow-up and consent-safe SMS/email | [#319](https://github.com/Masterleeaus/Supercharged/issues/319), [#328](https://github.com/Masterleeaus/Supercharged/issues/328), [#338](https://github.com/Masterleeaus/Supercharged/issues/338) |
| Campaigns and marketing | Lead qualification, reactivation, review invitations, follow-up, contact suppression and attribution | [#336](https://github.com/Masterleeaus/Supercharged/issues/336), [#360](https://github.com/Masterleeaus/Supercharged/issues/360), [#361](https://github.com/Masterleeaus/Supercharged/issues/361) |
| Customer chatbot mode | A tenant-grounded customer-chatbot builder inside Supercharged, sharing the existing agent/knowledge architecture rather than a duplicate engine | [#48](https://github.com/Masterleeaus/Supercharged/issues/48), [#335](https://github.com/Masterleeaus/Supercharged/issues/335) |
| Connector framework | Manifest registry, SDK, per-company OAuth/credential vault, sync/replay, calendar, payments, field-service and messaging integration | [#349](https://github.com/Masterleeaus/Supercharged/issues/349)–[#359](https://github.com/Masterleeaus/Supercharged/issues/359) |
| Governance and execution | Real, schema-validated tool handlers with declared risk, consent, company scope, idempotency and human approval | [#364](https://github.com/Masterleeaus/Supercharged/issues/364), [#365](https://github.com/Masterleeaus/Supercharged/issues/365) |

**Database invariant:** Supercharged owns the target managed PostgreSQL database and its ordered migration registry, including protected native-auth tables and modular business domains. Central and Logto are not target runtime or migration dependencies. This is a target contract, not proof that all donor data has migrated or that production cutover is complete.

**Workspace invariant:** one customer-facing Supercharged workspace does not require a monolithic codebase or unrestricted shared-table writes. Keep modular domain boundaries, one target writer per entity, authenticated APIs/events, idempotency and audit. Use donor APIs only as temporary migration adapters; retire old services only after capability/data migration, reconciliation, two-company isolation, rollback and staging acceptance.

**AI product invariant:** Assistant is reactive; Agent Teams are proactive and goal-driven; Smart Tasks are defined event/schedule workflows that run deterministic logic first and call AI only when needed. Five functional teams (Sales, Customer Service, Growth, Operations, Finance Administration) use nine reusable capability domains. No nine independent AI implementations and no always-running agent swarm.

The 2026-11-17 connector and VoltAgent issue groups represent **plans and PR branches**, not a complete production connector store or agent runtime. Reconcile donor-source terms and approved licensing before redistributing any imported agent framework.

## System boundaries

- **Identity and control plane:** Supercharged owns native user authentication, sessions, account recovery, companies, memberships, roles, permissions, entitlements and audit in its managed application database. No Logto, Central OIDC or separate identity-provider deployment.
- **Supercharged:** the unified customer-facing application/workspace, AI Assistant, five Agent Teams, Smart Tasks, communications, connector orchestration and cross-domain workflow coordination.
- **Business Management module (Sorted donor):** customers, jobs, quotes, field execution, staff and invoicing.
- **Scheduling & Dispatch module (Scheduled donor):** bookings, calendar, availability, dispatch scheduling and retained site/page-building capability.
- **Workforce module (Skilled donor):** course publication, learning, assessments and verified competencies. Migrate and verify assessed outcomes before retiring donor data/services.
- **Front Desk:** the single WordPress plugin remains standalone-capable for local Free booking and uses signed, tenant-bound Supercharged services only in integrated hosted mode.
- **Front Desk:** the **single WordPress plugin/distribution channel**. Its standalone Free local booking continues to work independently. Optional connected/hosted features use signed, tenant-scoped Supercharged APIs and explicit consent. No separate Front Desk Pro application or login.

Supercharged's migration registry is the only target schema authority. Existing Drizzle, plugin and donor migrations must be inventoried, reconciled and staged; do not push unreviewed schema changes to production. [#51](https://github.com/Masterleeaus/Supercharged/issues/51), [#250](https://github.com/Masterleeaus/Supercharged/issues/250) and [#253](https://github.com/Masterleeaus/Supercharged/issues/253) track this acceptance.

## Architecture and code map

| Path | What to inspect |
| --- | --- |
| `server/` | Express API, plugin loader, auth, communications providers, messaging/inbox, AI and booking-tool adapters |
| `server/plugins/` | Plugin manifest and loading/enablement safeguards |
| `server/engines/` | Voice/telephony engines, provider adapters and reusable engine contracts |
| `server/modules/` | Feature modules, customer widgets, chatbot and workflow ownership |
| `client/` | React/Vite application, tenant/admin and agent UI |
| `shared/` | Shared Drizzle schema, types and domain contracts |
| `migrations/` | Supercharged-owned ordered migration registry; review and reconcile donor/plugin migrations before deployment |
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

Donor source-code migration is explicitly tracked in [Sorted #629](https://github.com/Masterleeaus/Supercharged/issues/629), [Scheduled #630](https://github.com/Masterleeaus/Supercharged/issues/630), [Skilled #631](https://github.com/Masterleeaus/Supercharged/issues/631) and [Central capability extraction #632](https://github.com/Masterleeaus/Supercharged/issues/632). Each is linked to its donor repository in the issue. These are open migration workstreams, not completed code transfers.

Current integrated delivery is tracked in [Supercharged-native identity and tenancy #471](https://github.com/Masterleeaus/Supercharged/issues/471), [shared runtime #474](https://github.com/Masterleeaus/Supercharged/issues/474), [connectors #476](https://github.com/Masterleeaus/Supercharged/issues/476), [Front Desk and any-platform connector #477](https://github.com/Masterleeaus/Supercharged/issues/477), [five Agent Teams and nine capability domains #489](https://github.com/Masterleeaus/Supercharged/issues/489), [Smart Tasks #613](https://github.com/Masterleeaus/Supercharged/issues/613), and [unified business workspace #614](https://github.com/Masterleeaus/Supercharged/issues/614). These are implementation plans, not release claims. The public website at [titanzero.io](https://github.com/Masterleeaus/Titan-zero-website) markets the one Supercharged platform. Front Desk remains the separate WordPress plugin/distribution channel; its page must not list the retired At.Work apps as products. Issue checklists are optional tracking aids. Close each issue when its own acceptance criteria are verified and evidence is recorded; do not automatically reopen it for unchecked or missing checklists. Transfer distinct unfinished requirements before closing duplicate work. **Deployment, licensed redistribution and hosted service availability have not been certified by this README.**

## Find every README and developer guide

- **[Historical Central login notes](README_CENTRAL_LOGIN.md)** — obsolete reference only; do not follow for current setup. Supercharged-native authentication is tracked in #471.
- **[Complete README directory](docs/README_DIRECTORY.md)** — direct links to every README-style file in this repository, including component, test, vendor and historical documentation.
- **[Unified workspace architecture](docs/UNIFIED_WORKSPACE_ARCHITECTURE.md)** — historical architecture notes; reconcile against the current one-app decision in #615 before use.
- **[Documentation index](docs/README.md)** — curated entry point to the main technical guides and developer workflows.
- **[Legacy platform map](https://github.com/Masterleeaus/Central/blob/main/docs/PLATFORM_MAP.md)** — historical reference only; not the target architecture.


## Parallel AI development — 14 December 2026

The next 30 days use a coordinated three-agent delivery model: ChatGPT coordinates architecture, issue decomposition, independent review and integration; Claude account 1 focuses on platform foundations; Claude account 2 focuses on donor/domain consolidation. This changes delivery capacity and ownership, not product architecture or release standards.

- [Parallel AI execution guide](docs/AI_EXECUTION/README.md) — ownership, claiming, branch/PR protocol, integration cadence and quality gates.
- [ChatGPT operating guide](docs/AI_EXECUTION/CHATGPT.md)
- [Claude account 1 operating guide](docs/AI_EXECUTION/CLAUDE_ACCOUNT_1.md)
- [Claude account 2 operating guide](docs/AI_EXECUTION/CLAUDE_ACCOUNT_2.md)
- [Execution programme issue #636](https://github.com/Masterleeaus/Supercharged/issues/636)

Use issue-level ownership and one active writer per shared file/schema/migration. Additional AI capacity does not waive tests, security, tenant isolation, independent review or release acceptance.
