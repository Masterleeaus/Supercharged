## Authoritative product boundary — 14 December 2026

- **Only customer-facing business application:** Supercharged. Do not create or market separate Sorted, Scheduled, Skilled, Synced, Solo, Central, Agent Team or Smart Tasks applications, logins, subscriptions or deployment targets.
- **Public website:** https://titanzero.io for marketing, product information, documentation, pricing and support.
- **Application entry point:** https://titanzero.pro for Supercharged registration, login, account recovery and the authenticated workspace.
- **Donor repositories:** Sorted, Scheduled and Skilled are source/history only. Migrate only required capabilities into Supercharged modules; do not retain their app shells or competing data authorities.
- **Front Desk:** the single WordPress plugin and distribution channel. Free local booking remains independent; optional connected mode uses the secure, tenant-bound Supercharged contract.
- **Identity:** Supercharged owns native authentication, companies, memberships, roles, permissions, entitlements and audit. Central/Logto are not target dependencies.

This boundary is governed by the root [README](https://github.com/Masterleeaus/Supercharged/blob/main/README.md), [master roadmap #615](https://github.com/Masterleeaus/Supercharged/issues/615) and [MVP scope](https://github.com/Masterleeaus/Supercharged/blob/main/docs/MVP_SCOPE.md). If older text conflicts, treat it as historical and do not implement it.

---

> **MVP-first execution override — 14 December 2026:** Follow [docs/MVP_SCOPE.md](../MVP_SCOPE.md), master roadmap #615 and Post-MVP register #637. Current MVP critical path: #471, #194, #250–#254 → #614 → #629/#630 → #477 → #473; #632 removes Central/Logto dependencies. #474 is optional and limited to a minimal reactive Assistant. Do not start or block MVP on [POST-MVP] issues such as #476, #489, #613, #631, voice/chatbot/campaign work, broad integrations or workforce learning. One active writer per shared file/schema/migration still applies; security and acceptance gates are unchanged.

# Supercharged — parallel AI execution guide

> **Current operating guide, 14 December 2026.** Master roadmap: [#615](https://github.com/Masterleeaus/Supercharged/issues/615). Execution programme: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).

## Purpose

Use the available ChatGPT Pro account and two Claude Pro accounts (Claude Duet) to accelerate delivery during the next 30 days without creating conflicting code, duplicate implementations or weaker release standards.

This is an execution model, not a change to product architecture. Supercharged remains the only application, owns native authentication and tenancy, and absorbs the required Sorted, Scheduled and Skilled capabilities as modules.

## Agent roles

| Agent | Primary responsibility | Initial issue areas |
|---|---|---|
| ChatGPT | **Primary Supercharged implementation and integration owner** for donor consolidation: inspect donor source, port/adapt MVP capabilities into Supercharged, own target-domain code and PRs for #629/#630, run tests, integrate and merge only after independent checks. Also coordinates #615/#636/#473. | #629 Sorted and #630 Scheduled (sequential bounded slices); target-code integration and PR merge authority; #615/#636/#473 coordination |
| Claude account 1 | Platform foundations: native auth, tenancy, shared AI runtime, connectors, security and platform contracts | #471, #194, #250–#254; #474 only if the minimal Assistant is non-blocking; #476 is Post-MVP |
| Claude account 2 | **Donor-source analyst and migration mapper**: inspect Sorted/Scheduled source, map capabilities and provenance to the agreed MVP, identify reusable code and dependencies, prepare precise source-to-target plans and review evidence. No overlapping writes to Supercharged domain code. | Read-only source analysis for #629/#630; source maps, acceptance/test cases and PR review support; #631 Skilled is Post-MVP |

These are default lanes, not permission to edit every file in a category. Work is assigned at issue and file-boundary level. If a dependency crosses lanes, agree the interface and owner before coding.

## Active allocation and implementation authority\n\nEffective immediately, ChatGPT is the accountable implementation owner for the Supercharged target-side Sorted/Scheduled MVP consolidation, including business-domain schema declarations, their ordered SQL migrations, route/store code and tests. ChatGPT is the sole writer for `shared/schema.ts`, `migrations/**` and schema/migration registry files during these migration slices. ChatGPT may create branches, change target code, open PRs, run checks and merge its own migration PRs only after a separate review and all required CI/security gates pass. This replaces the earlier rule that ChatGPT takes implementation work only when explicitly assigned.\n\nClaude account 1 retains exclusive ownership of platform foundation files/issues (#471, #194, #250–#254) unless an explicit handoff is recorded. Claude account 2 works from donor repositories and produces source-to-target maps, provenance, behaviour notes and test/acceptance cases; it must not edit the same Supercharged target files or schemas as ChatGPT. If a donor finding requires target changes, hand it to ChatGPT with exact source commit/path and proposed adaptation.\n\nChatGPT owns #629 and #630 implementation sequencing and the business-domain schema/migration files required by those issues. Claude account 1 owns the auth/tenant runtime files; coordinate the company-context API before routes depend on it. Package manifests and lockfiles remain single-writer and require explicit handoff. Work #629 first, then #630, except for isolated security fixes that can be safely completed without schema conflicts. Skilled #631 remains Post-MVP.\n\nMerging means selectively adapting required capabilities into the single Supercharged app—not merging entire donor repositories, histories, app shells, auth systems or databases. Every coherent slice uses a branch and PR; never push directly to main. ChatGPT may merge only after independent review (Claude account 1 or another reviewer not authoring that slice), required CI passes, migrations/rollback are reviewed, and tenant/security acceptance is satisfied. If independent review is unavailable, leave the PR open.\n\n## Non-negotiable rules

1. **One issue, one accountable implementation owner.** A reviewer is not a second implementer.
2. **One active writer per shared file.** Do not concurrently change the same schema, migration sequence, lockfile, API contract, generated file or component.
3. **Claim before editing.** Check issue comments and the ownership register, then post agent/account, issue, branch, scope, and intended files. If ownership is unclear, stop and ask the coordinator.
4. **Branch and PR per coherent unit.** Never commit directly to main. Use a descriptive branch such as `agent/claude-1/471-auth-session-hardening`.
5. **Small slices.** Prefer independently buildable/testable PRs over giant cross-cutting branches. Record dependencies explicitly.
6. **No architecture drift.** No Logto, Central OIDC, separate Sorted/Scheduled/Skilled apps, duplicate auth, duplicate AI runtime or competing domain writers.
7. **No unsupported completion claims.** A route, UI, prompt, stub, static test or merged PR is not proof of a working end-to-end feature.
8. **Security is not delegated away.** Enforce tenant scope server-side, least privilege, approvals, consent, idempotency, audit and secret hygiene. The author cannot self-certify high-risk security acceptance.
9. **Test and report honestly.** List exact commands, environments, outcomes and skipped tests. Never claim a test passed if it was not run.
10. **Independent review before merge.** ChatGPT or a separate reviewer checks scope, tests, architecture, regressions and security. Resolve comments and required CI before merge.
11. **Keep issue status accurate.** Link PRs and evidence; close only when the issue's own acceptance criteria are met. Move deferred requirements to linked issues. Unchecked unrelated checklist items are not automatic blockers.
12. **Protect secrets and data.** Never commit credentials, account tokens, API keys, production secrets, customer data or private account/credit details. Use approved local/secret-store configuration.

## Claim and handoff protocol

Before work:
- Read root [README](../../README.md), [master roadmap #615](https://github.com/Masterleeaus/Supercharged/issues/615), this guide and the assigned issue.
- Inspect current main, open PRs, recent commits and active issue comments.
- Comment with: agent/account, issue number, branch, exact scope, files/directories to be changed, dependencies and planned checks.
- If another agent owns a shared file or contract, negotiate a handoff; do not edit around them.

When handing off:
- Summarise changed files and design decisions.
- Link branch/PR and commits.
- State tests run and exact results.
- List known risks, unresolved review comments, migrations and rollback requirements.
- Identify the next dependency or owner; do not assume the next agent has hidden context.

## PR contract

Every PR description must include:
- Linked issue(s) and acceptance criteria addressed.
- Scope included and explicitly excluded.
- Files, schema, migrations and public/internal contracts changed.
- Tests run, environment, result and any tests not run.
- Security/tenant/permission/consent implications.
- Migration, deployment and rollback notes where relevant.
- Remaining work and linked follow-up issues.

## Integration cadence

- **Start of each work session:** coordinator refreshes issue/PR state and the ownership register; agents claim only ready, unowned work.
- **During the session:** short implementation slices; publish early PRs for interface review; avoid long-lived unintegrated branches.
- **At each handoff:** update issue comments and ownership register.
- **Daily integration checkpoint:** review CI, conflicts, blocked dependencies, merged work, regressions and next-ready tasks.
- **End of the 30-day credit window:** prioritise merging and verifying completed work over starting more parallel branches.

## Work sequencing

1. Stabilise and verify the Supercharged-native identity/tenancy foundation (#471 and dependencies).
2. Agree canonical module/API and schema ownership before MVP donor code migration (#629/#630); #631 Skilled learning and competency migration is Post-MVP.
3. Deliver the optional minimal reactive Assistant only if it does not delay MVP (#474). Defer #476, #489 and #613 to Post-MVP.
4. Deliver and test the MVP journey: customer/service → booking → quote → job → staff assignment → completion/evidence → invoice → payment status.
5. Run cross-module regression, tenant isolation, migration reconciliation, security and production-readiness gates (#473).

Parallelism should follow the dependency graph. Claude account 2 can map donor capabilities while ChatGPT implements a different, already-understood target slice; neither may edit the same target files. Claude account 1 owns platform prerequisites. Do not let two agents independently implement the same prerequisite.

## Ownership register

The issue comment is the live claim record. Keep this table current when assignments change.

| Workstream | Default agent | Active issue | Branch / files | Status |
|---|---|---|---|---|
| Platform auth/tenant runtime | Claude account 1 | #471, #194, #252 | Auth/session middleware, company scope and tenant runtime files; no shared schema/migration edits | Assigned; acceptance evidence pending |
| Supercharged target implementation/integration | ChatGPT | #629 then #630; business schema/migrations | `shared/schema.ts`, `migrations/**`, domain routes/services/tests; coordinate auth/tenant API | Active — #629 claimed\n| Donor source analysis and mapping | Claude account 2 | #629/#630 (source-side only) | Donor repositories; no overlapping Supercharged target writes | Ready for source mapping |
| Programme coordination/review | ChatGPT | #615, #636, #473 | Roadmap, execution docs, release coordination | Active |

Do not infer that a default lane means an issue has been claimed or implementation has started.

## Capacity and credits

The user reports USD 500 per week in temporary credits for each Claude account for the next month. This is a ceiling/capacity opportunity, not a spending target or a delivery guarantee. Do not publish private account details or credentials. Measure throughput by merged, tested, accepted outcomes and integration delay—not token consumption, prompts, generated lines or agent activity.

## Current authority

- Product architecture and priorities: [#615](https://github.com/Masterleeaus/Supercharged/issues/615) and root README.
- Parallel AI operating model: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).
- CI, PR reconciliation and release gates: [#473](https://github.com/Masterleeaus/Supercharged/issues/473).
- Platform auth/tenancy: [#471](https://github.com/Masterleeaus/Supercharged/issues/471).
- Shared AI runtime: [#474](https://github.com/Masterleeaus/Supercharged/issues/474).
- Connectors: [#476](https://github.com/Masterleeaus/Supercharged/issues/476).
- MVP domain migrations: [#629](https://github.com/Masterleeaus/Supercharged/issues/629), [#630](https://github.com/Masterleeaus/Supercharged/issues/630). Skilled migration [#631](https://github.com/Masterleeaus/Supercharged/issues/631) is Post-MVP.

If this guide conflicts with the master roadmap on product scope, #615 wins. If an issue conflicts with the security/release gates, the gates win until the owner explicitly updates them.
