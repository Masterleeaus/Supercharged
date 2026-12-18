# Titan Workforce Platform Extension Migration — Agent Handoff

You are responsible only for the extensions packaged in this ZIP. Treat each included extension as production code and return a freshly verified cumulative ZIP for every extension you change.

## Objective

Bring every assigned extension up to the canonical Titan AI Workforce architecture so Titan AI Workforce can orchestrate the complete business without duplicating extension domain logic.

The invariant is strict:

**Titan AI Workforce owns employee identity, organisational roles, hierarchy, teams, responsibilities, assignments, work items and orchestration. Extensions own domain data and publish execution surfaces only: capabilities, tools, commands/actions, read/data sources, signals/events, workflow bindings and evidence/outcome interfaces.**

Do NOT let an extension create or own competing Workforce employees/roles. Legacy extension-local AI-agent definitions may be retained only as explicitly marked compatibility/reference data where required for migration; they must not remain an active source of Workforce identity.

## Canonical tenancy

Use `company_id` as the canonical tenant/company boundary in new contracts, persistence, authorization, queries, traces and tests. Do not introduce `tenant_company_id` except inside an explicitly documented legacy compatibility/migration path.

## Required work for EACH extension

1. Deep-scan the full cumulative source before editing. Find bugs, regressions, dead/unwired code, unsafe behavior, broken integrations, legacy agent/role ownership and architectural drift. Fix concrete defects you encounter.
2. Preserve the extension's domain ownership. Do not move CRM, accounting, field-service, mapping, security, etc. business logic into Workforce.
3. Remove/disable active extension-owned Workforce identity definitions. Convert them into canonical capability/responsibility/work-type bindings where appropriate.
4. Publish a stable Workforce-facing contract describing at minimum:
   - provider/extension identity and version;
   - canonical capability IDs;
   - tools/read operations;
   - commands/side-effecting actions;
   - data/read-model sources;
   - emitted/consumed signals;
   - work types/responsibility bindings;
   - required governance/risk/assurance/autonomy constraints;
   - evidence/outcome surfaces;
   - availability/degradation semantics.
5. Capability availability must fail closed. An installed extension must not imply authority. Availability, authorization, governance, risk and autonomy are separate decisions.
6. Do not infer licences, prices, geographic coverage, emergency service, permissions or authority from missing data.
7. Side-effecting actions must route through the platform's governed execution boundary/Command Bus where that is the canonical platform path. Reads must remain non-mutating.
8. Emit or expose enough lifecycle information for Workforce to distinguish `available`, `degraded`, `unavailable`, `missing_provider`, `blocked`, and `policy_disabled` where applicable.
9. Provider removal/disable/upgrade must not mutate an employee's role identity or silently grant fallback authority.
10. Where multiple providers can satisfy one capability, expose provider provenance/version and do not create ambiguous unpinned executable work.
11. Add/upgrade machine-readable manifest metadata and tests without breaking installer compatibility required by the package's current installer baseline.
12. Add executable regression tests for the new contract, not source-string checks alone where runtime/unit coverage is practical.
13. Keep backward compatibility only where needed, clearly mark compatibility adapters, and do not let compatibility paths become the new authority source.

## Expected deliverables

For every changed extension return:

- one cumulative extension ZIP;
- a `WORKFORCE-INTEGRATION-REPORT.md` inside it;
- a machine-readable `workforce-integration.json` (or equivalent manifest section) enumerating published surfaces;
- fresh verification evidence including PHP syntax, JSON parsing, available extension tests, and new Workforce contract tests;
- SHA-256 of the final ZIP.

Also return one batch-level `AGENT-BATCH-REPORT.md` summarising:

- extensions changed / unchanged;
- active legacy role/agent ownership removed;
- capabilities/tools/commands/signals published by extension;
- unresolved blockers;
- tests and exact pass counts;
- final ZIP names + SHA-256.

## Safety / scope

Do not edit Titan AI Workforce itself in this batch. Do not fabricate missing APIs in other extensions. If another extension contract is needed, define a narrow adapter/interface or record the dependency in the report. Do not claim completion unless final ZIPs exist and verification was run against their extracted contents.


### Batch focus
Make finance and action execution usable by Workforce end-to-end. Separate financial reads from mutations, expose deterministic ledger/reconciliation work types and evidence, route side effects through Command Bus, expose connector provenance, and ensure Interaction Engine consumes/produces governed work surfaces rather than becoming an authority source.

## Extensions in this batch

- Titan-Financial-Engine
- Titan-Ledger
- Titan-Connect
- Titan-Command-Bus
- Titan-Interaction-Engine
