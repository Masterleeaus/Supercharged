> **MVP-first execution override — 14 December 2026:** Follow [docs/MVP_SCOPE.md](../MVP_SCOPE.md), master roadmap #615 and Post-MVP register #637. Current MVP critical path: #471, #194, #250–#254 → #614 → #629/#630 → #477 → #473; #632 removes Central/Logto dependencies. #474 is optional and limited to a minimal reactive Assistant. Do not start or block MVP on [POST-MVP] issues such as #476, #489, #613, #631, voice/chatbot/campaign work, broad integrations or workforce learning. One active writer per shared file/schema/migration still applies; security and acceptance gates are unchanged.

# Supercharged — parallel AI execution guide

> **Current operating guide, 14 December 2026.** Master roadmap: [#615](https://github.com/Masterleeaus/Supercharged/issues/615). Execution programme: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).

## Purpose

Use the available ChatGPT Pro account and two Claude Pro accounts (Claude Duet) to accelerate delivery during the next 30 days without creating conflicting code, duplicate implementations or weaker release standards.

This is an execution model, not a change to product architecture. Supercharged remains the only application, owns native authentication and tenancy, and absorbs the required Sorted, Scheduled and Skilled capabilities as modules.

## Agent roles

| Agent | Primary responsibility | Initial issue areas |
|---|---|---|
| ChatGPT | Programme coordination, architecture decisions, dependency mapping, issue decomposition, independent review, integration and release verification | #615, #636, #473; review all streams; take implementation work only when explicitly assigned |
| Claude account 1 | Platform foundations: native auth, tenancy, shared AI runtime, connectors, security and platform contracts | #471, #194, #250–#254; #474 only if the minimal Assistant is non-blocking; #476 is Post-MVP |
| Claude account 2 | Product/domain consolidation: donor inventory and migration into Supercharged modules | #629 Sorted and #630 Scheduled MVP slices only; #631 Skilled is Post-MVP |

These are default lanes, not permission to edit every file in a category. Work is assigned at issue and file-boundary level. If a dependency crosses lanes, agree the interface and owner before coding.

## Non-negotiable rules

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

Parallelism should follow the dependency graph. Do not let two agents independently implement the same prerequisite.

## Ownership register

The issue comment is the live claim record. Keep this table current when assignments change.

| Workstream | Default agent | Active issue | Branch / files | Status |
|---|---|---|---|---|
| Platform foundations | Claude account 1 | Unclaimed until explicitly posted | To be recorded in issue comment | Not started |
| Domain/donor consolidation | Claude account 2 | Unclaimed until explicitly posted | To be recorded in issue comment | Not started |
| Programme coordination/review | ChatGPT | #615, #636, #473 | Documentation, issue/PR review; implementation only when assigned | Active |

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
