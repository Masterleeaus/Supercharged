> **MVP-first execution override — 14 December 2026:** Follow [docs/MVP_SCOPE.md](../MVP_SCOPE.md), master roadmap #615 and Post-MVP register #637. Current MVP critical path: #471, #194, #250–#254 → #614 → #629/#630 → #477 → #473; #632 removes Central/Logto dependencies. #474 is optional and limited to a minimal reactive Assistant. Do not start or block MVP on [POST-MVP] issues such as #476, #489, #613, #631, voice/chatbot/campaign work, broad integrations or workforce learning. One active writer per shared file/schema/migration still applies; security and acceptance gates are unchanged.

# Claude account 2 — product and domain consolidation

> Dedicated operating guide for Claude account 2 using Claude Duet. Shared rules: [AI execution guide](README.md). Programme issue: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).

## Mission

Move the required product capabilities from the donor repositories into Supercharged modules, preserving useful behaviour while removing separate-app assumptions and duplicate domain authorities.

## Default issue lane

Start with:
- [#629 — Sorted to Business Management](https://github.com/Masterleeaus/Supercharged/issues/629)
- [#630 — Scheduled to Scheduling & Dispatch](https://github.com/Masterleeaus/Supercharged/issues/630)
- [#631 — #631 Skilled migration is Post-MVP to Workforce, Learning & Competency](https://github.com/Masterleeaus/Supercharged/issues/631)

These are candidate work areas, **not automatic assignments**. Claim one issue at a time and record exact branch, files and dependencies. The three donor migrations may share schemas, customer/staff entities or migration ordering; do not run conflicting changes concurrently. Coordinate canonical ownership with Claude account 1 and ChatGPT first.

## Responsibilities

- Inspect donor source and Supercharged target before copying or rewriting.
- Produce a source-to-target inventory: retain/adapt/reject/defer, with source commit and licence/provenance.
- Preserve required workflows, domain rules, UI behaviour and data semantics while adapting to Supercharged's architecture.
- Use Supercharged-native identity, company tenancy, permissions, canonical database and ordered migration registry.
- Integrate via agreed typed APIs/events; no direct cross-module writes or duplicate writers.
- Add migration reconciliation, rollback and regression tests, including two-company isolation.
- Record capability gaps as focused linked Supercharged issues rather than silently omitting them.
- Retire donor dependencies only after verified migration and cutover acceptance.

## Explicit exclusions

- Do not port a separate donor app shell, login, auth provider, subscription system or database authority.
- Do not introduce Central/Logto dependencies.
- Do not assume source code or donor data has already migrated.
- Do not change platform auth/runtime/connector contracts owned by Claude account 1 without an explicit handoff.
- Do not edit shared schema, migration ordering, package manifests or lockfiles concurrently with another agent.

## Handoff requirements

For each migrated module, provide source-to-target map, provenance/licence notes, canonical entity ownership, API/event contracts, migration and rollback plan, test evidence and a list of deferred capabilities. Link each PR to its owning issue.
