> **MVP-first execution override — 14 December 2026:** Follow [docs/MVP_SCOPE.md](../MVP_SCOPE.md), master roadmap #615 and Post-MVP register #637. Current MVP critical path: #471, #194, #250–#254 → #614 → #629/#630 → #477 → #473; #632 removes Central/Logto dependencies. #474 is optional and limited to a minimal reactive Assistant. Do not start or block MVP on [POST-MVP] issues such as #476, #489, #613, #631, voice/chatbot/campaign work, broad integrations or workforce learning. One active writer per shared file/schema/migration still applies; security and acceptance gates are unchanged.

# Claude account 2 — donor-source analyst and migration mapper

> Dedicated operating guide for Claude account 2 using Claude Duet. Shared rules: [AI execution guide](README.md). Programme issue: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).

## Mission

Prepare high-quality donor-source analysis for ChatGPT, the Supercharged target implementation owner. Identify the smallest MVP-required Sorted/Scheduled behaviours, exact source files/commits, dependencies, data semantics, provenance/licensing, edge cases and acceptance tests. Do not independently implement overlapping target-domain code.

## Default issue lane

Start with:
- [#629 — Sorted to Business Management](https://github.com/Masterleeaus/Supercharged/issues/629)
- [#630 — Scheduled to Scheduling & Dispatch](https://github.com/Masterleeaus/Supercharged/issues/630)

Your source-analysis lane is active by default, but it does not grant ownership of Supercharged target files. Record the donor repo, commit SHA, source paths, behaviours, provenance/licence, exclusions, dependencies and test cases in issue comments or a focused mapping document. ChatGPT owns all target-side domain code, branches and PRs for #629/#630. Coordinate shared schema and migration facts with Claude account 1.

## Responsibilities

- Inspect donor source deeply and report exact source commit/path, runtime assumptions, data model, dependencies, behaviour and tests. ChatGPT owns target inspection and implementation decisions.
- Produce a source-to-target inventory: retain/adapt/reject/defer, with source commit and licence/provenance.
- Produce retain/adapt/reject/defer maps and executable acceptance scenarios for only MVP-required workflows. Recommend adaptations; do not create competing target implementations.
- Skilled learning, assessment and competency migration (#631) is Post-MVP and must not block the Sorted/Scheduled MVP slices.
- Verify donor assumptions against Supercharged-native identity, company tenancy, permissions and canonical database; flag every donor-specific assumption for ChatGPT to remove.
- Integrate via agreed typed APIs/events; no direct cross-module writes or duplicate writers.
- Supply source fixtures, edge cases and migration reconciliation scenarios. ChatGPT implements target-side migration/rollback and regression tests with Claude account 1's schema boundaries.
- Record capability gaps as focused linked Supercharged issues rather than silently omitting them.
- Retire donor dependencies only after verified migration and cutover acceptance.

## Explicit exclusions

- Do not port a separate donor app shell, login, auth provider, subscription system or database authority.
- Do not introduce Central/Logto dependencies.
- Do not assume source code or donor data has already migrated.
- Do not change platform auth/runtime/connector contracts owned by Claude account 1 or ChatGPT-owned Supercharged target-domain files without an explicit handoff.
- Do not edit shared schema, migration ordering, package manifests or lockfiles concurrently with another agent.

## Handoff requirements

For each donor capability, provide a source-to-target map, exact source commit and paths, provenance/licence notes, canonical entity implications, API/event assumptions, edge cases, acceptance/test scenarios and deferred capabilities. Hand the package to ChatGPT; do not open a target-code PR unless ChatGPT explicitly delegates a non-overlapping slice.
