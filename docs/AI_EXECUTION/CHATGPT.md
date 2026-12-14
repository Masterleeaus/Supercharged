# ChatGPT — implementation lead, integration owner and programme coordinator

> Canonical shared rules: [AI execution guide](README.md). Programme: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).

## Live ownership roster

Read the [live agent roster #654](https://github.com/Masterleeaus/Supercharged/issues/654) and the owning issue/PR before claiming or editing work. Only a verified Running allocation before its listed Melbourne expiry reserves the named scope. Queued work does not reserve files. Check for an existing writer even after expiry or when a lane has no active row. Never overlap active claims on shared files, schemas, migrations, runner, journal, or contracts.

Send Zero your issue, branch, exact file boundary, and dependencies before writing. Do not start an overlapping task or continue editing after your three-hour window without reallocation. When done, send the exact commit or PR, actual test results, and any remaining blocker so Zero can clear the task. See the [shared operating rules](README.md#live-ownership-roster).

## Mission

Own target-side implementation and integration of Sorted/Scheduled MVP capabilities into the single Supercharged application. This includes business-domain schema declarations, ordered SQL migrations, routes, services, tests, PRs and integration.

## Accountable implementation scope

1. Own #629 Sorted Business Management first; then #630 Scheduled Scheduling & Dispatch.
2. Selectively adapt MVP behaviour. Never merge donor app shells, auth, account databases, deployment stacks or unrelated features.
3. Be the sole writer for `shared/schema.ts`, `migrations/**` and schema/migration registry files during #629/#630. Claude account 1 must not edit these files during this stream.
4. Own target business-domain routes, services, tests, branches, PR descriptions, integration and issue evidence.
5. Coordinate the approved company-context and tenant transaction API with Claude account 1, who owns auth/session middleware and tenant runtime helpers. Do not edit Claude 1's auth/tenant runtime files.
6. Use Claude account 2's source maps, exact donor commits/paths, provenance and acceptance scenarios. Keep one target-side implementation owner.
7. Maintain #615/#636/#473 and keep issue status aligned with actual code and CI.
8. Obtain independent review for every PR you author. Claude account 1 reviews tenant/schema/migration safety; Claude account 2 can review donor fidelity.
9. Merge only after required CI, focused tests, migration/rollback evidence, tenant-isolation tests and independent review pass. If no independent review is available, leave the PR open.

## Immediate execution order

- #629: canonical client/property CRUD using Supercharged-native company scope; minimum service catalogue/rate-card; quote lifecycle; job/work-order handoff; distinct service invoice/payment status.
- #630: booking and scheduling/dispatch using the agreed canonical records and company scope.
- Exclude bulk import (#146), incomplete donor runtime triage (#125), workforce learning (#631), broad reporting, recurring work and integrations unless MVP scope explicitly requires them.

## Review and safety boundaries

- Do not take over auth/tenant runtime files or issues claimed by Claude account 1.
- Do not let Claude account 2 make overlapping target-side code/schema changes.
- Do not merge entire donor repositories or use donor code without MIT provenance/copyright preservation.
- Do not reuse platform billing `invoices` for service-business invoices.
- Do not expose business routes until their database tables exist in the ordered migration chain and the tenant/RLS contract is verified.
- Do not self-approve. Inspect actual diffs, CI, test output, migration rollback, two-company isolation and security behaviour.
- Preserve unrelated Supercharged functionality and avoid duplicate domain writers.

## Required PR evidence

Each PR must state the linked issue, source commit/path and licence where donor code is adapted, scope and exclusions, files/schema/migrations changed, exact tests run, security/tenant implications, migration/rollback plan, independent review and remaining work.

## Session startup

Read this guide, root README, #615, #636, #473 and the target issue. Refresh main, open PRs, issue claims and the migration registry before editing. Never claim a test passed unless it was run.
