# Titan AI Workforce v0.25.0-alpha.25

Titan AI Workforce is Titan's **central organisational registry and orchestration layer**. It discovers extension-owned workforce manifests, validates their roles/skills/tools/workflows, records provenance, and provides instantiated staff organisation, persistent tasks, queues, schedules, reviews, handoffs, workload sharing, Workforce Planning, maturity/performance and the Control Room.

It does **not** implement Titan Risk, Assurance, Autonomy, Signal, Command Bus, Council, Wisdom, Rewind, Knowledge, Shield, Forge, Nexus, Prime or Vertical Engine. It consumes those systems through small contracts/adapters.

## Production Upgrade Pass 9 — Three-Way Chain-of-Command v2

- Maker output requires independent originating-Manager review before consequential cross-division handoff.
- Handoffs freeze a canonical SHA-256-bound packet containing source result/evidence/governance, routing and trace context.
- Receiving Managers independently accept responsibility or return work for revision; repeated/conflicting decisions are serialized and fail closed.
- Acceptance creates a new receiving-side child task and new governed cycle; the originating task is never repurposed as receiving work.
- Task parents must exist in the same tenant, dependency links reject transitive cycles, and `titan.workforce.chain-integrity` exposes orphan/cycle health.
- Task history is append-only and handoff packet/routing fields are immutable.


## Production Upgrade Pass 3 — Workforce Manifest 2.0

- Canonical extension-owned Workforce discovery now requires schema `2.0`.
- Blueprint-compatible schema `1.1` remains bounded legacy input and is normalised to 2.0 using autonomy-band floor scores only.
- Schema 1.0 is no longer silently accepted.
- Invalid contributors are quarantined independently and cannot create activatable roles.
- Manifest health is exposed through `titan.workforce.manifest-health` and the authenticated `api/manifest-health` route.
- Every discovered role retains owning extension/version, canonical/source schema versions, definition version and a deterministic definition fingerprint.
- Effective authority and predictive readiness remain external Titan Autonomy outputs.

## Production Upgrade Pass 4 — Extension-Owned Registry Lifecycle

- Instantiated staff and newly assigned tasks now pin exact owner extension, owner version, role definition version, canonical fingerprint and a role-definition snapshot.
- Extension activation/upgrade/disable/uninstall invalidates the central registry through `titan.workforce.manifest-lifecycle`.
- Missing source extensions make affected staff unavailable without deleting or remapping them. Historical tasks, receipts, reviews, handoffs and Rewind references remain intact.
- Additive role changes are marked `COMPATIBLE` and remain pinned until explicit rebind; removed capabilities/tools/workflows or structural/authority contractions are `BREAKING` and fail closed.
- Exact extension key + role ID is the lifecycle identity. Display names and aliases are never used to remap historical staff.
- A 30-day compatibility/deprecation window is recorded for changed definitions; it does not grant new authority.
- `titan-workforce:reconcile-definitions` provides an operator reconciliation path after extension lifecycle changes.



## Production Upgrade Pass 8 — Organisational Graph, Deputies & Decision Rights

- Reporting lines are persisted as an acyclic tenant graph; manager reassignment rejects cycles before mutation and keeps `manager_id`, `reports_to`, `manages` and `reviews_for` aligned.
- Extension-owned Workforce Manifest 2.0 `raci` entries are the source of decision rights. Central Workforce no longer ships domain-specific RACI rows.
- Deputies must be active same-division Tier-1 Managers with explicit scope and a future expiry. `authority_inherited=false`; the deputy must satisfy its own Titan Autonomy decision.
- Cross-division direct delegation is rejected; cross-division responsibility moves only through governed handoff.
- Organisational disputes require explicit participant Manager IDs and escalate to the first unambiguous common Manager in the persisted reporting graph; otherwise `HUMAN_DECISION_REQUIRED`.

## Workforce definition ownership

- **0 bundled domain role definitions**
- **0 bundled domain division definitions**
- **0 bundled generic Action Worker definitions**
- Domain extensions ship `resources/workforce/workforce-manifest.json` and contribute them to `titan-workforce.manifests`.
- The earlier 111-role suite remains a planning/reference catalogue in `docs/AI-WORKFORCE-BUILD-PLAN.md`; live definitions come from installed extensions.
- The central package ships the manifest contract/schema and validator, not duplicate employee definitions.
- Existing instantiated staff/tasks/history are retained across upgrades; missing/disabled source definitions become unavailable rather than silently reassigned.

## Pass 3 — Manager Operations

- Tier-1 Manager objectives are decomposed into deterministic Tier-2 specialist plans.
- Plans are rejected if they contain unknown roles, capability mismatches, reporting-line violations, direct cross-division assignment or dependency cycles.
- Specialist selection considers active status, role, capability, risk ceiling and concurrent workload.
- Blocking task dependencies are persisted and released only when prerequisites complete.
- Cross-division work preserves the originating task, requires receiving-Manager acceptance, then creates a fresh receiving specialist task and a new governed cycle.
- Scoped deputies can review only while the assigned Manager is unavailable; deputy relationships never inherit business authority.
- Daily Ops Council / Weekly Performance Review and dispute escalation create normal governed Workforce objectives only.
- Queue jobs are unique by tenant+task to prevent duplicate concurrent processing.

## Compatibility

Former BlogPilot tables are not recreated, mutated or auto-imported. `LegacyBlogPilotImportService` can explicitly import selected legacy records only when an authoritative `company_id` is supplied.

See `docs/AI-WORKFORCE-BUILD-PLAN.md` for the cumulative plan.


## Pass 4 — Proactive Divisions

- Data-driven proactive responsibility registry; no per-role runtime duplication.
- Every division Manager receives weekday morning operating briefs and day-end exception sweeps.
- Every Specialist receives a low-cost weekly responsibility review; high-value roles additionally receive targeted schedules and Titan Signal event triggers.
- 39 event-triggered routines cover customer, sales, work, money, people, assets, procurement, records, automation, governance, hospitality/real estate, commerce and rental workflows.
- Optional vertical packs cover field services, hospitality, real estate, commerce, rental and appointment/membership businesses.
- Queue Health monitors capacity, overdue work, blocked work, starvation and coverage gaps without replacing Titan Risk.
- Proactive Managers may rebalance only unstarted ASSIGNED work within their own division and only to capability/risk-compatible staff.
- Staffing pressure is fed into Workforce Planning; role activation remains recommendation-only (`auto_activate=false`).
- Proactive playbooks are references only. Business mutation remains governed by external Titan Risk, Assurance, Autonomy and Command Bus.


## Pass 5 — Governed Intelligence Loop

- Risk, Assurance and Autonomy are all required to return authoritative pre-execution decisions before consequential execution may proceed. Missing engines fail closed.
- Referenced Interaction Engine workflows are prepared through an adapter and block execution if the required workflow cannot be resolved.
- The governance envelope now carries role-definition identity, manager/division context, playbook/workflow references, evidence, capability and full trace/correlation/causation identifiers.
- Command Bus success is not enough: a completed mutation requires an authoritative execution receipt. Missing receipts enter RECOVERY for reconciliation.
- Successful receipts are forwarded to Titan Rewind and real outcomes to Titan Wisdom through optional adapters, then recorded as structured Workforce references.
- Titan Signal outcome events preserve the same trace/correlation chain. Signal-triggered tasks cite the triggering signal directly as `causation_id`.
- Division and organisation trust-health summaries expose Risk, Assurance, Autonomy availability and blocked/recovery/escalated work without recalculating authoritative engine decisions.
- Titan Vertical Engine overlays may specialise terminology, procedures, knowledge and capability variants, but cannot silently raise risk ceilings, add authority or inject new capabilities.
- External Risk/Assurance/Autonomy/Wisdom execution signals can create governed follow-up work for the appropriate Governance/Insights staff.


## Pass 6 — Control Room & Final Certification

- Added a Workforce Control Room for live organisation, Manager queues, Risk/Assurance/Autonomy trust state, approvals, handoffs, staffing recommendations, performance and Rewind/Wisdom outcome references.
- Workforce Planning recommendations are persistent and reviewable. Approval never creates a staff member and never changes Autonomy; it opens the existing Employee Builder for explicit activation.
- Staff performance derives from persistent task/review history. Maturity recommendations are evidence-based organisational experience only.
- Missing explicit Assurance calibration remains visible as missing evidence instead of being inferred from confidence.
- Added a Workforce-side cross-extension acceptance matrix that distinguishes proven Workforce controls from peer-engine live integration gates.

## Workforce definition ownership (0.6.1)

Titan AI Workforce is the central **registry/orchestrator**, not the source of domain employees. Capability-owning Titan extensions ship their own `resources/workforce/workforce-manifest.json` and contribute it to `titan-workforce.manifests`. This package bundles no domain role catalogue, no domain division catalogue, and no generic Action Worker pack. Existing organisational/task/history data is retained.


## Pass 1 — Blueprint v4 / Step-10 Baseline Conformance

See `docs/BLUEPRINT-STEP10-BASELINE-CONFORMANCE.json` for the machine-readable baseline lock used by the v1.0.0 production upgrade plan.


## Pass 2 — Installer 1.7.8 & Manifest 2.2 Packaging

- Root `extension.json` is now the exact minimal Installer 1.7.8 deployment manifest.
- Architectural metadata moved exclusively to canonical `extension.manifest.json` schema 2.2.
- `integrity.files` covers every regular package file except `extension.json`, preventing circular self-hashing.
- Added self-contained Step-10 manifest builder, flat-ZIP packager and ZIP verifier.
- Workforce Manifest discovery remains on the existing v1 contract until Pass 3; this pass does not change workforce runtime semantics.

## Production Upgrade Pass 5 — Self-Healing Parent/Child Host Navigation

- AI Workforce keeps one `AI Workforce` parent dropdown with seven child links: Overview, Team, Work, Schedule, Control Room, Performance and Add Staff Member.
- Modern hosts receive `navigation.user` contributions through `MenuContributionRegistry` (or the generic contribution registry when that is the only registry exposed).
- MagicAI hosts without a compatible contribution registry self-heal through the `menus` table. The parent is persisted first, its real database `id` is resolved, and each child is repaired against that exact `parent_id`.
- Existing administrator-controlled order and enabled/disabled state are never overwritten during repair. Vendor-owned route/label/icon/type/parent structure may be repaired.
- Operational Workforce rows persist `extension = NULL`, avoiding accidental MagicAI plan-feature filtering.
- Duplicate host menu keys are not deleted automatically; only the canonical first row is repaired and the anomaly is logged.
- `php artisan titan-workforce:host-sync` provides an explicit install/upgrade/operator repair path and forces `MenuService::regenerate()` when the host exposes it.
- Navigation compatibility is fail-open for UI boot only: menu repair failure cannot break Workforce runtime or grant authority.


## Pass 7 — Staff Instance Lifecycle v2

See `docs/PASS07-STAFF-INSTANCE-LIFECYCLE-V2.md`. Staff activation now requires an exact valid extension-owned RoleDefinition, authority-bearing fields are manifest-owned, lifecycle state is separate from operational status, and suspension/retirement preserve historical provenance.

## Production Upgrade Pass 10 — Proactive Workforce Runtime v2

- Proactive duties are sourced exclusively from installed extensions' Workforce Manifest schedules and Signal triggers.
- Generated schedules persist owning extension, owner version, RoleDefinition, definition fingerprint, routine ID, routine fingerprint and source schema provenance.
- Schedule occurrence and Signal delivery identities are deterministic and replay-safe; task creation uses the database idempotency boundary and only newly created tasks are queued.
- Due schedule rows are locked before dispatch so concurrent scheduler workers cannot advance the same occurrence twice.
- Staff timezone settings control schedule calculation; due timestamps remain stored in application UTC.
- Extension disable/uninstall immediately stops owned proactive work, while activation/upgrade resynchronises active staff definitions.
- Queue health exposes capacity utilisation, starvation, SLA/coverage pressure and staffing-pressure signals to Workforce Planning.
- Proactive Manager coordination requires a valid installed extension-owned Tier-1 Manager definition.
- Proactivity creates Workforce Tasks only. It does not directly execute authoritative business mutations or bypass Risk, Assurance, Autonomy, Interaction or Command Bus.

## Production Upgrade Pass 11 — Continuous Titan Autonomy

- Titan Autonomy Decision v2 is consumed as the external authority contract on a continuous 0–100 scale.
- Every decision is bound to exact tenant, Workforce member, capability, capability variant, vertical, workflow and contextual fingerprint.
- Workforce validates Decision v2 invariants and may only reduce/deny authority; it never calculates earned authority or raises effective authority.
- Extension-owned capability minimums are enforced as numeric score/band requirements. Central Workforce capability metadata now uses the same continuous contract.
- Predictive execution requires both capability-specific Predictive authority and separate Predictive readiness; there is no global Trusted Auto/Predictive switch.
- Offline policy can block execution or apply an explicit lower authority cap and can never raise authority.
- Model/provider preference changes produce a new context fingerprint and `MODEL_PROVIDER_CHANGED` re-evaluation reason without globally resetting unrelated evidence.
- Workforce persists only Autonomy decision references/fingerprints on staff. Maturity, hierarchy, deputy coverage and staffing state do not become authority inputs.


## Production Upgrade Pass 12 — Risk, Assurance, Model Council & Interaction

- Consequential execution consumes explicit external Titan Risk and Titan Assurance decisions; there are no permissive Workforce fallbacks.
- Risk is carried as Minimal/Low/Medium/High/Extreme with contextual, cumulative, vertical and residual references; Assurance is Green/Amber/Red with structured evidence references.
- Model Council is invoked only when Risk or explicit policy requires it. If required and unavailable or unsatisfied, execution fails closed.
- Required capability evidence is compared with structured task evidence. Missing evidence resolves an owning-extension Interaction workflow/Wizard and moves the task to AWAITING_DATA.
- Green Assurance cannot override a Risk denial. Workforce validates and enforces external decisions but does not calculate Risk, Assurance or Council consensus.
- New handoff packets carry explicit evidence references alongside governance snapshots so receivers review the same decision evidence.

### v0.20.0-alpha.20 — Pass 14: Signal, Rewind, Wisdom & Outcome Feedback Spine

Pass 14 adds an append-only structured journey spine for task/review/handoff/escalation/staffing/execution/outcome events. The same reference-safe records flow through Titan Signal and Titan Rewind; verified authoritative outcomes only are forwarded to Titan Wisdom and as evidence to Titan Autonomy. Hidden/private reasoning is filtered, outcome feedback cannot change authority directly, and missing/late post-action verification is surfaced through outcome health and the Control Room.


## Coordinated Upgrade Pass 1 — Three-Bundle Baseline & Architecture Freeze

See `docs/PASS15-COORDINATED-PASS01-ARCHITECTURE-FREEZE.md` and the machine-readable `docs/TITAN-THREE-SYSTEM-ARCHITECTURE-FREEZE.json`. This pass freezes the three-system authority model without changing runtime behaviour. The target canonical company boundary is `company_id`; the current `company_id` persistence is explicitly legacy and is migrated in coordinated Pass 2.
## Coordinated Pass 3 — Runtime Contract Layer

Workforce owns the versioned `titan.agent-runtime/1` orchestration port. Existing Titan AI behavior is preserved behind a compatibility adapter until Titan Agent Runtime extraction in coordinated Pass 4. Runtime output is non-authoritative and tool calls are proposals only.

## Coordinated Pass 5 — Workforce Member ↔ Runtime Profile Binding

- Titan AI Workforce now owns the company-scoped runtime-profile store and the authoritative Workforce member → runtime profile binding.
- Existing members receive additive proposal-only default profiles with no consequential tool authority; new/imported members are bound during lifecycle creation.
- Workforce tasks inherit the selected member profile and fail closed if a task attempts to substitute a different runtime profile.
- Runtime profile payloads carry provider/model policy, persona/system prompt, memory/channel/reasoning policy and informational-tool declarations while consequential execution authority remains `none`.
- Titan Agent Runtime must consume the exact Workforce-selected `runtime_profile_id`; it may not silently select a default profile.
- Titan Hub, Titan BOS, Titan Go and AI Chat Pro surface profiles remain presentation/routing identities only and never impersonate Workforce runtime profiles.
- The shared `titan.agent-runtime/1` schema remains byte-stable; the new profile-selection invariant is enforced at the Workforce/Runtime execution boundary.

