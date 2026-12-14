# Supercharged — parallel AI execution guide

> Operating guide, 14 December 2026. Master roadmap: [#615](https://github.com/Masterleeaus/Supercharged/issues/615). Programme: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).

## Live ownership roster

Read the [live agent roster #654](https://github.com/Masterleeaus/Supercharged/issues/654) and the owning issue/PR before claiming or editing work. Only a verified Running allocation before its listed Melbourne expiry reserves the named scope. Queued work does not reserve files. Check for an existing writer even after expiry or when a lane has no active row. Never overlap active claims on shared files, schemas, migrations, runner, journal, or contracts.

**Allocation:** Report the agent lane, issue, scope, branch/PR, exact file boundaries, and dependencies to Zero. Zero keeps at most one active allocation per ChatGPT agent. Every allocation expires three hours after its recorded Melbourne timestamp. This roster covers ChatGPT agents coordinated by Zero; other contributors still record their claims on the owning issues/PRs.

**Completion or expiry:** Report the exact commit or artifact, tests actually run, and what remains. Zero removes completed or expired task cells, not agent rows or repository records. No automatic renewals. If the window expires while you're still working, preserve your branch and pause edits until ownership is verified and a fresh allocation is recorded. If a scheduled refresh is late, the displayed expiry still applies.

## Product boundary

- Supercharged is the only customer-facing business application.
- `titanzero.io` is the public website; `titanzero.pro` is the Supercharged application/login.
- Sorted, Scheduled and Skilled are donor repositories. Migrate only required capabilities into Supercharged modules; do not retain separate app shells, auth, databases or competing writers.
- Front Desk remains the WordPress plugin. Free local booking works independently; connected features use secure, tenant-scoped Supercharged APIs.
- Supercharged owns native authentication, company tenancy, permissions, entitlements and audit. No Central/Logto/OIDC dependency.

Follow [MVP_SCOPE.md](../MVP_SCOPE.md), #615 and Post-MVP register #637. The MVP journey is enquiry/customer → booking → quote → job → staff assignment → completion/evidence → invoice/payment status. Keep bulk import, workforce learning, recurring work, broad reporting/integrations and other donor parity out of MVP unless #615 explicitly changes scope.

## Active AI allocation

Current Sorted source-to-target analysis: [SORTED_MIGRATION_MAP.md](SORTED_MIGRATION_MAP.md) (tracked in [PR #639](https://github.com/Masterleeaus/Supercharged/pull/639)).

| Agent | Accountable role | Current lane |
|---|---|---|
| **ChatGPT** | **Target-side implementation and integration owner.** Selectively ports/adapts donor capabilities into Supercharged, owns target business-domain code, schema declarations, SQL migrations, tests, branches, PRs and integration. | #629 Sorted first, then #630 Scheduled; owns `shared/schema.ts`, `migrations/**` and business-domain routes/services/tests for these slices. Also coordinates #615/#636/#473. |
| **Claude account 1** | Platform runtime owner: native auth, sessions, company membership resolution, tenant context/transactions, security middleware and platform contracts. Independently reviews ChatGPT's schema/migration work. | #471, #194, #252; provide review/support on #250/#251/#253/#254. Own auth/tenant runtime files and their tests, not shared schema or SQL migrations during #629/#630. |
| **Claude account 2** | Donor-source analyst and migration mapper. Produces exact source commit/path maps, capability disposition, provenance/licensing, runtime assumptions, edge cases and acceptance/test scenarios. | Source-side analysis for #629/#630 only. No overlapping Supercharged target-code/schema writes. #631 Skilled remains Post-MVP. |

### File and decision ownership

- **ChatGPT is the sole writer** for `shared/schema.ts`, `migrations/**`, and schema/migration registry files while implementing #629/#630. This includes business-domain entities and the target migration sequence.
- **Claude account 1 is the sole writer** for auth/session middleware, company-scope resolution, tenant-context/transaction helpers and their focused tests. Claude 1 must not edit `shared/schema.ts` or `migrations/**` during the donor integration stream.
- **Claude account 2 works from donor repositories** and writes source maps/analysis only. It does not independently port the same capability into Supercharged.
- ChatGPT coordinates the approved company-context and tenant-transaction interface with Claude 1 before exposing domain routes. Package manifests and lockfiles always require an explicit single-writer handoff.
- If a dependency crosses lanes, agree the interface and file owner before editing. One active writer per file/schema/migration is mandatory.

### Implementation and merge authority

ChatGPT may create branches, change target code, open PRs, run checks and merge its migration PRs only after:
1. an independent reviewer other than the PR author has reviewed the diff;
2. required CI and focused tests pass;
3. schema changes have ordered, reversible migration and rollback/recovery evidence;
4. tenant isolation, authorization and negative/two-company tests pass;
5. no unresolved security or blocking review comments remain.

Claude account 1 is the preferred reviewer for auth/tenant/schema/migration safety. Claude account 2 can review donor fidelity and source provenance. If independent review is unavailable, leave the PR open. Never push directly to main or bypass branch protection.

“Merging Sorted/Scheduled” means selectively adapting required capabilities into the one Supercharged app—not merging entire repositories, histories, app shells, auth systems, deployment pipelines or databases. No donor data cutover or retirement claim without reconciliation and acceptance evidence.

## Non-negotiable engineering rules

1. One issue, one accountable implementation owner; reviewers do not co-implement.
2. One active writer per shared file, schema, migration, lockfile, API contract or generated file.
3. Claim work before editing; record issue, branch, scope, files, dependencies and checks in the issue thread.
4. Use a dedicated branch and PR for every coherent slice; never commit directly to main.
5. Prefer small, independently buildable/testable vertical slices.
6. No separate Sorted/Scheduled/Skilled apps, duplicate auth, Central/Logto, duplicate AI runtime or competing domain writers.
7. A route, UI, prompt, stub, static test or merged PR is not proof of a working end-to-end feature.
8. Enforce tenant scope server-side; use least privilege, approvals, consent, idempotency, audit and secret hygiene.
9. Report exact test commands, environments, outcomes and skipped tests. Never claim unrun tests passed.
10. Keep issue status accurate. Close only when its actual acceptance criteria are verified; move non-MVP requirements to #637 or another linked issue.
11. Never commit credentials, API keys, production secrets, customer data or private account/credit details.

## Work sequence

1. Stabilise native auth and tenant runtime (#471/#194/#252) while ChatGPT maps the target business schema/migration gaps.
2. ChatGPT implements Sorted #629 in small slices, starting with customer/property, then service catalogue/quote, job handoff and service invoice/payment model.
3. ChatGPT implements Scheduled #630 after shared entity and scheduling interfaces are clear.
4. Skilled #631, broad connectors #476, Agent Teams #489, Smart Tasks #613, advanced Assistant/runtime and workforce learning are Post-MVP.
5. Run cross-module regression, fresh/upgrade/rollback migration checks, two-company isolation and release gates (#473).

## Ownership register

The issue comment is the live claim record; update it when assignments change.

| Workstream | Owner | Issue/files | Status |
|---|---|---|---|
| Sorted target implementation | ChatGPT | #629; `shared/schema.ts`, `migrations/**`, business domain modules | Active; branch and PR #639 started |
| Scheduled target implementation | ChatGPT | #630; after #629 interfaces are stable | Queued |
| Auth/tenant runtime | Claude account 1 | #471/#194/#252; auth/session and tenant runtime files | Assigned; handoff/review pending |
| Donor source mapping | Claude account 2 | #629/#630; donor repositories and mapping docs only | Assigned; target code not owned |
| Programme/release coordination | ChatGPT | #615/#636/#473 | Active |

Default allocation does not mean an external agent has actually started or completed work. Verify claims, commits and PRs in GitHub.

## Capacity and credits

Temporary account credits are a capacity ceiling, not a spending target or delivery guarantee. Measure throughput by merged, tested, accepted outcomes and integration delay—not token use or generated lines.

## Authority

- Product architecture/priorities: [#615](https://github.com/Masterleeaus/Supercharged/issues/615) and root README.
- AI execution allocation: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).
- Release/CI governance: [#473](https://github.com/Masterleeaus/Supercharged/issues/473).
- Native auth/tenant runtime: [#471](https://github.com/Masterleeaus/Supercharged/issues/471), [#194](https://github.com/Masterleeaus/Supercharged/issues/194), [#252](https://github.com/Masterleeaus/Supercharged/issues/252).
- Business-domain consolidation: [#629](https://github.com/Masterleeaus/Supercharged/issues/629), [#630](https://github.com/Masterleeaus/Supercharged/issues/630).
- Skilled migration: [#631](https://github.com/Masterleeaus/Supercharged/issues/631), Post-MVP.

If this guide conflicts with #615 on product scope, #615 wins. Security and release gates remain mandatory.
