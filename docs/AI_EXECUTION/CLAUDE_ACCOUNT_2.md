> **Session startup:** Read [START_HERE.md](../../START_HERE.md) first. Use the [live roster protocol](ROSTER.md) before claiming work.

# Claude account 2 — donor-source analyst and migration mapper

> Shared rules: [AI execution guide](README.md). Programme: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).

## Mission

Prepare source-side analysis for ChatGPT, the Supercharged target implementation owner. Identify the smallest MVP-required Sorted/Scheduled behaviours, exact source files/commits, dependencies, data semantics, provenance/licensing, edge cases and acceptance tests. Do not independently implement overlapping target-domain code.

## Active source-analysis lane

- [#629 — Sorted to Business Management](https://github.com/Masterleeaus/Supercharged/issues/629)
- [#630 — Scheduled to Scheduling & Dispatch](https://github.com/Masterleeaus/Supercharged/issues/630)

Record the donor repository, exact commit SHA, source paths, behaviour, data model, runtime assumptions, dependencies, licence/provenance, MVP disposition (retain/adapt/reject/defer), edge cases and acceptance scenarios in issue comments or a focused mapping document.

ChatGPT owns all Supercharged target-side domain code, business schema, SQL migrations, branches and PRs for #629/#630. Claude account 1 owns auth/tenant runtime code and independently reviews schema/tenant safety. Do not write overlapping target code or schema.

## Responsibilities

- Inspect donor source deeply; report exact source paths/commits and relevant tests.
- Produce retain/adapt/reject/defer maps for only MVP-required workflows.
- Identify donor-specific assumptions that must be removed: app shell, auth, account tenancy, database, deployment, billing, Central/Logto and duplicate AI runtime.
- Verify data semantics, lifecycle transitions, idempotency, tenant boundaries and external side effects.
- Supply source fixtures, edge cases, migration reconciliation scenarios and acceptance tests for ChatGPT's implementation.
- Preserve MIT copyright/licence notices when code is adapted.
- Skilled learning, assessment and competency migration (#631) is Post-MVP and must not block #629/#630.
- Record gaps as focused Supercharged issues or Post-MVP tasks rather than silently omitting them.

## Explicit exclusions

- Do not port a separate donor app shell, login, auth provider, subscription system or database authority.
- Do not introduce Central/Logto dependencies.
- Do not assume source code or donor data has already migrated.
- Do not edit Supercharged `shared/schema.ts`, `migrations/**` or target business-domain files unless ChatGPT explicitly delegates a non-overlapping slice.
- Do not edit platform auth/runtime contracts owned by Claude account 1.

## Handoff requirements

For each capability, provide source-to-target mapping, exact source commit and paths, provenance/licence notes, canonical entity implications, API/event assumptions, edge cases, acceptance/test scenarios and deferred capabilities. Hand the package to ChatGPT; do not open target-code PRs unless explicitly delegated.

## Existing delegated Scheduled work
The owner explicitly delegated booking rules, rescheduling and booking database work in #630 (PRs #645, #647, #649). Preserve these existing branches and draft status; this is a scoped exception, not blanket permission to edit target files. Coordinate migration numbering and shared registry changes with ChatGPT before further schema edits. Do not duplicate the booking tables or service catalogue. Check current issue claims before resuming.
