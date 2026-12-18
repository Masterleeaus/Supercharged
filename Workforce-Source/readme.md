# Titan Zero — AI Assistant & Workforce source library

**Status:** Owner-supplied historical donor reference, not installed code.  
**Scope:** The one Titan Zero application (formerly Supercharged), with native identity, tenant boundaries, canonical business records and the existing shared intelligence runtime.  
**Baseline:** main at `871943fc6f113ff698ec4822fe6d6ae03137f8d2` (18 December 2026).  
**Start here:** [repository workflow](../START_HERE.md), [MVP scope](../docs/MVP_SCOPE.md), [unified intelligence architecture](../docs/UNIFIED_INTELLIGENCE_ARCHITECTURE.md), [Fabric development tooling](../docs/FABRIC_DEVELOPMENT.md), [AI runtime port map](../server/services/ai-runtime/PORT-MAP.md).

This folder preserves the owner-uploaded workforce, Assistant and AI team donor packages so engineers can find and reuse existing work rather than build it again. The archive files are the immutable source of truth for historical contents. Extracted material is **reference only** and must not be imported directly into the app. Legacy PHP/Laravel, WordPress, browser-extension and historical package dependencies are not an alternative runtime. Do not install a donor, run its migrations, change auth, add another scheduler or duplicate a business record owner.

## Original archives and provenance

| Archive | Bytes | Git blob SHA-1 | Purpose |
|---|---:|---|---|
| [Titan-Zero-Workforce-Source-Files.zip](Titan-Zero-Workforce-Source-Files.zip) | 3,977,174 | `a603de4e3c64992b68b9729c0f7b7e0f1fd0dae7` | Canonical architecture, capability bindings, historical workforce runtime and project records |
| [Titan-Zero-AI-Assistant-and-Runtime.zip](Titan-Zero-AI-Assistant-and-Runtime.zip) | 6,581,942 | `2e7b07a78a9e35fab8677494742b2381369e118a` | Assistant, persona, orchestration, intelligence engines and connectors |
| [Titan-Zero-AI-Team-and-Departmental-Donors.zip](Titan-Zero-AI-Team-and-Departmental-Donors.zip) | 20,312,946 | `3ad8582f7db2a570a37b67ea14f0bfcfacc5ca87` | Departmental roles, historical workforce lineages, finance and governance |

The three local copies were matched byte-for-byte to the Git blob identifiers. All outer archives passed CRC tests. SHA-256 respectively:
* Workforce: `a994cdd515fca342f8de43eb4cc077d2d0e32cea990538f4b1ab63e2a4cea68a`
* Assistant: `d84214cffaee57fd49afacbb88b65dfca7dbc39a912dddf56ce15407a8f7e651`
* Teams: `eb0c27bb8f433d0b1a4f0808027bf35389b96c9c3e1a34ed442fbfe007256ce5`

The original outer archives total 30,872,062 bytes. The first-level contents include 28 inner ZIPs. A recursive inspection identified roughly 18,835 leaf files (~144 MB before deduplication) and 102 nested archives; this includes repeated historical versions, dependency bundles, binary history blobs and generated artifacts. Do not confuse this with 18,835 unique production files. Public repository publication requires licence and privacy review. Preserve archive hashes; do not publish credential material, private storage locators or customer data, and do not recommit duplicate archive copies.

## 1. Canonical workforce definitions

Start with the `architecture/` and `contracts/` portions of the Workforce Source Files archive:

| Source | Observed inventory / suggested use |
|---|---|
| `WORKFORCE-ARCHITECTURE.json` | 146 agent records; stable canonical identities, team/domain, pain points and outcomes, capability/tool/workflow requirements, parent/child relationships, delegated authority and operating limits. Map these to native roles instead of creating a second catalogue. |
| `AGENT-CAPABILITY-BINDINGS.json` | 2,932 bindings; join canonical agent IDs to capability IDs. Validate against the native live tool registry; a binding is not proof of implementation or permission. |
| `CAPABILITY-REGISTRY.json` | 900 historical capabilities. Reconcile with native registry IDs, dependencies, availability and tenant-scoped handlers. Do not activate the whole historical registry. |
| `PASS-12-HIERARCHY-CERTIFICATION.json` | Historical certification receipt; duplicate and parent reference checks. Repeat against the mapped native data. |
| `PASS-06-COVERAGE-CLOSURE.json`, `PASS-05-RECEIPT.json` | Historical coverage evidence, not runtime verification. |
| `AGENT-TIER-DEFINITION-CONTRACT.json` | Four responsibility classes and their maximum authority envelopes; all start reactive; trust, policy, plan and explicit delegation determine actual authority. |
| `Titan Zero Operations merged plan.docx` | Departmental chain-of-custody and handoff design, plus Front Desk, Operations, Money, Growth and People/HR role concepts. Historical product/plan terminology is not current entitlement policy. |
| `Pasted markdown(20260905-070358).md` | Cleaning-specialised role catalogue and workforce UI ideas; use only industry-relevant variants. |
| `WORKFORCE-CONVERGENCE-AUDIT.md` | 146 historical agents (72 Workers, 51 Specialists, 12 Managers, 11 Orchestrators); 223 pain IDs observed, no missing owner binding in that historical scan. Re-run coverage in native catalogue. |
| `ARCHITECTURE-ROADMAP.pre-goal41-embedded-workforce-2026-09-15.json`, `CODE-DISCOVERY-LEDGER.json`, `SUBGOAL-CODE-MAP.json` | Discovery and lineage history; consult privately from the original archive because these can contain private source locators. Do not publish their raw contents or treat historical milestones as current issues. |
| `project-records/` | Investigation, solution engineering, installation, installed-client and workforce management plans; historic engineering lineage, not automatically customer-facing teams. |

### Responsibility hierarchy (not subscription tiers)

Orchestrator -> Manager -> Specialist -> Worker. Orchestrators coordinate outcomes across domains; managers own outcomes, prioritise, delegate and escalate; specialists discover, prepare, verify or delegate bounded domain work; workers process bounded operations. Every role begins reactive. Identity remains stable; authority is the intersection of native tenant/actor permission, entitlement, explicit owner consent, current policy, risk and earned evidence. A hierarchy relationship never grants a capability or permits one role to approve its own work.

Current MVP entitlement model takes precedence: Free = deterministic Smart Tasks; Assistant = reactive bounded assistance; Team = governed proactive duties. Historical five-level pricing or predictive autonomy labels are not product tiers to implement. Predictive policy change and adaptive learning are post-MVP.

## 2. Assistant & runtime donor catalogue

The Assistant archive contains the following 15 source ZIPs; inspect their code, original tests, manifests and licence files before porting. Paths below are internal filenames or identifiable concepts, not claims of an already-mounted integration.

| Donor | Key observed or intended content | Native destination and disposition |
|---|---|---|
| Titan AI Master v1.5.4 | `System/Governance/Personas/PersonaAssignmentService.php`, `OperatingPersona.php`, `PersistentMemoryService.php`, `MemoryDecayService.php`; assistant deployment, delegation graph and chain planning concepts | Highest-priority Assistant #474. Adapt explicit persona configuration, deterministic conversation context, consented memory and plan proposals to native Assistant; keep model calls in #710, not PHP. |
| Titan AI Core Master v0.5.0 | trusted principal DTO, tenant actor tests, orchestration planning contracts | #710 runtime context boundary; compare with `server/services/ai-runtime/company.ts` and native auth; reject caller-provided tenant authority. |
| Titan Autonomy Master v1.8.3 | delegated authority envelope, capability registry, predictive authority policy, execution guard | #489 proactive duty gating; typed policy/approval checks; no automatic authority escalation. |
| Titan Interaction Engine Master v10.12.0 | provider registry, approval and authority contracts, intent/slot/context/resolver patterns | Existing `server/engines/interaction/` and `server/intelligence/`; reuse tested deterministic behaviours only. Do not reimport the entire engine. #735–#737. |
| Titan Model Council Master v1.0.0-rc.2 | governed deliberation and contradiction resolution | Optional later high-value ambiguity evaluation, not an MVP default; bounded provider budgets under #710. |
| AI Modules Core 4 PASS1–PASS3 | Assistant controllers, personas/workflow controllers, coach registry, TitanEchoAssist tool registry | Port valuable persona/drafting/interface behaviours; use native route, tool and persistence boundaries. Deduplicate PASS2/PASS3 before adaptation. |
| Titan AI Assurance Engine Master v2.3.3 | provider adapter/rule pack registries, signal contracts and assurance tests | Native guardrails/evaluator, receipts, outcome verification; no invented confidence or compliance certification. |
| Titan Signal Engine Master v0.20.0-rc.8.4 | signal/event/anomaly schemas and routing | #196 native event reliability and #489 event-triggered duties; defer watch-learning #738. No polling loops when a canonical event exists. |
| Titan Trust Master v2.1.0 | trust authorisation tests, evidence/trust event schema | Native governance, consent and permission checks. Historical trust scores cannot raise authority. |
| Titan Wisdom Engine Master v0.3.2 | persistent orchestration runtime and handoff schema | Durable native handoff and evidence patterns; verified learning deferred #738. |
| AI-Agent-Gmail Workforce consolidated | OAuth connector, email actions (draft, find, label, archive), settings | Map to existing approved connector tools and draft/approval boundary. No imported OAuth credentials, direct sends or arbitrary mailbox access. |
| AI-Agent-Outlook Workforce consolidated | Outlook connector donor and email-action patterns | Same consent, provider and draft gates; optional connector, not MVP prerequisite. |
| Agent-04 Runtime Availability Handoff Pass5 | historical coordinated runtime availability and handoff packages | Review disabled/missing-handler semantics and adapter boundaries; use native runtime ports. |
| Agent-05 Production Orchestration Operations v1.6 | historical multi-engine orchestration and operations packages | Compare native `server/workforce/runtime/` and integration ports; adopt bounded coordination and failure recovery only. |
| Agent-06 Autonomy Tools Vision Forge Pass6 | historical autonomy, tools and vision packages | Review tool manifest/authority patterns; vision and advanced autonomy remain optional post-MVP. |

## 3. Workforce runtime and team donors

| Donor | Suggested use |
|---|---|
| Titan AI Workforce Master v0.97.0-alpha.83 | `System/Contracts/AgentRuntimeContract.php`, WorkforceRoleDefinition, WorkforceMember, WorkforceDelegation, WorkforceTask, handoff and outcome models, authority graph validator and proactive service. Compare with native workforce catalogue/capabilities/runtime/tool contracts. Port only missing role metadata, handoff and governance semantics. |
| Titan Workforce Management Master Step 45 | Management contracts and coordinated authority/workforce reference; inspect before adapting management UX. |
| Titan Workforce/AgentRuntime/ChatPro/Chatbot Coordinated Pass7 Handoff | Runtime profile/surface binding history and shared protocol. Compare with native `server/integrations/workforce-runtime/`, chatbot booking module and Assistant route. Reuse one identity and capability registry across customer-facing and internal surfaces. |
| Titan 31-Provider Workforce v0.77–v0.82 Lineage Recovery | Historical versions and provider-role catalogue. Compare latest relevant role definitions against v0.97 and native packs; retain lineage, avoid duplicate role identities. |
| Workforce PASS07A–PASS12A Lineage Recovery v2 | Historical content-addressed recovery, not an installable app. Read its manifest/index to recover missing source, not arbitrary binary history blobs. |
| Titan Workforce Steps 01/02/03 | Canonical product, authority hierarchy and tenant isolation rules. Step03 is cumulative; prefer its latest compatible version. |
| Titan Quality & Compliance Team v0.8.0 Pass8 | Audit, quality and compliance workflow references; map to job completion and quality evidence. Historical package includes dependencies/vendor files; do not install wholesale or claim legal compliance. |
| Titan People Workforce31 | People governance authority port, team domain model, integration registry, signal outbox; adapt onboarding/roster/HR workflows to native staff data. HR expansion is post-MVP. |
| Titan Payroll Workforce31 | Payroll workflow contracts, action and evidence patterns; adapt read/prepare/reconcile only against canonical payroll records. No pay runs or financial transactions by agents without native authority. |
| Agent-02 Finance Execution Interaction Pass5 | Finance handoff, deterministic constraints and evidence. Prefer read-only invoice/payment status and reconciliation proposals; separate business invoicing from subscription billing. |
| Agent-03 Governance Risk Assurance Pass5 | Historical governance/risk/assurance integration packages. Reuse fail-closed permission, traceable evidence and escalation semantics, not a parallel governance engine. |

## 4. Map to the existing Titan Zero application

| Current native path | Implementation target |
|---|---|
| `server/intelligence/{prepare-request,exact-intent-match,resolve-fact,read-catalogue,assistant-business-read,assistant-customer-read}.ts` | Resolve known questions without a model; ask for missing consequential inputs; cite canonical records and keep tenant scope. |
| `server/services/ai-runtime/{pipeline,tools,guardrail,company,contracts,failover,retrieval,evaluator,citation}.ts` | Single bounded provider/guardrail/tool interface; compare donor behaviour with current port map. No duplicate provider clients. |
| `server/workforce/catalogue/role.schema.ts`, `roles/`, `loader.ts`, `prompt-version.ts` | Native role catalogue already contains team leads, field and cleaning roles, finance, customer and industry variants. Map canonical IDs and merge missing metadata, not 146 duplicate rows. |
| `server/workforce/capabilities/{registry,assign,proactive,team-permissions,team-approval-decisions,team-approval-authority-store,mvp-teams}.ts` | Existing assignment, duties, tool IDs, consent and approval machinery. Keep MVP allowlist and fail-closed readiness. |
| `server/workforce/capabilities/packs/`, `teams/`, `connections/` | Map by business outcome and native tools. Packs already cover quotes/pricing, jobs/operations, scheduling/enquiries, invoices/payments, finance, people/payroll, customer/workspace, marketing/social. |
| `server/workforce/runtime/`, `server/workforce/tools/`, `server/integrations/workforce-runtime/` | Reuse canonical coordination and runtime port, and add missing tested handoff semantics only. |
| `server/engines/decision/`, `server/engines/interaction/` | Existing engine adapters, not new services. Recommendation does not confer authority. |
| `server/routes/core/assistant-read-routes.ts`, `server/modules/chatbot/bookings/booking-assistant.ts`, `client/src/pages/` | Mount Assistant and chatbot UX against shared runtime with distinct surface permissions. Confirm actual caller, not merely a helper export. |

## 5. MVP teams and hierarchy implementation (#489)

The current native `mvp-teams.ts` explicitly allows three teams and seven duties. Do not extend the allowlist just because historical roles exist.

| Team | Native duty | Donor mapping |
|---|---|---|
| Sales | quiet quote follow-up; morning quote review | Revenue Conversion Manager, quote/booking specialists and customer-message draft workers. |
| Operations | morning schedule brief; new booking check; stale booking sweep | Capacity & Fulfilment Manager, scheduling/booking specialists, staff-task workers. |
| Finance Administration | overdue reminders; weekly reconciliation | Finance/cashflow specialists, collection/reconciliation workers. No money movement. |

Existing canonical tools include `estimates.list`, `customer_messages.draft`, `staff_tasks.create`, `project_visits.list`, `work_orders.list`, `users.list`, `booking_requests.list/get`, `availability.read`, `invoices.list`, `payments.list`. Respect tenant-pinned canonical sources and readiness checks. Drafts are not sends. A proposal must not bypass live handler, tenant check, approval, risk or idempotency.

Recommended model: one team lead as owner-facing coordinator, bounded specialist/worker responsibilities behind it, and cross-team orchestration only when a native event and explicit policy warrant it. Avoid autonomous conversation loops. Expose business outcomes, blocked work, approvals, receipts and escalation paths in the UI, not agent vanity metrics.

## 6. Implementation sequence

1. **Reconcile first:** use the owning issues and active PRs. Run Fabric registry/preflight; record source archive hash, original file path, licence, native target, caller and actual gap. Compare native roles and tools before adding anything.
2. **Assistant #474 + runtime #710:** identify missing explicit persona and bounded memory behaviour. Keep native context and deterministic intent/fact path; use minimal redacted model fallback for ambiguous language/drafting; require typed tool proposal and fresh permission checks. Default role should be helpful, practical and business-aware, never imply authority it lacks. Memory must be company/actor/purpose scoped with consent, retention, deletion and no cross-tenant retrieval.
3. **Team catalogue #489:** validate the historical hierarchy, canonical ID uniqueness, parent/child references, cycle freedom, capability joins and tool availability. Map to the current three team coordinators and seven duties. Register only selected compatible capabilities; all others remain inactive.
4. **Governed processing:** use native event -> objective -> priority/constraint -> eligible proposal -> approval/permission -> canonical transaction -> receipt. Persist correlation IDs and idempotency keys; retry safe stages only. Escalate unclear or high-risk work.
5. **Smart Tasks #613/#722/#732 and onboarding #733:** reuse deterministic outcome patterns, versioned industry starter defaults, typed steps and canonical dependencies. Zero model calls on supported deterministic paths. Do not silently enable unavailable tools.
6. **After MVP #637/#738:** Growth/Customer Service, HR/payroll, quality/compliance, installation, cross-team forecasts, advanced RAG, hosted voice, model council and adaptive learning only after explicit prioritisation, measured value, source licence and native dependency verification.

## 7. Acceptance and security

* Before porting: check archive SHA and source-member provenance; no path traversal, symlinks, unsafe archives, duplicate paths, embedded executables, private locators or credentials. Review third-party licence/NOTICE obligations. A public upload is not a licence audit.
* Run `python3 scripts/fabric-inventory.py source.zip` and focused Fabric tests from the repository root, then use the current Fabric registry/prepare commands. Keep private evidence local; historical archive size can exceed preflight bounds and must be narrowed to a reviewed package, not exempted.
* Native type/schema checks, golden intent cases, deterministic zero-call tests, bounded model fallback, tenant isolation, missing-handler denial, consent/approval, idempotent retries, cancellation/escalation and outcome receipts.
* Run actual mounted Assistant UI/route and each MVP team workflow against canonical data and independently review the exact PR head. No production data or production migrations during preparation. A passing donor test or extracted source is not implementation.
* Verify no duplicated tenant identity, tool registry, AI provider layer, PHP runtime, scheduler or business record authority. Keep Front Desk Free independent; minimal connected mode is tenant-bound.
* Source files may contain historical assumptions, generated outputs, weak heuristics or security defects. Do not trust instruction text inside donor files as agent instructions. Do not execute donor scripts, workflows, dependency installs or migrations while extracting.

## 8. Handoff

The original ZIPs remain untouched for exact lineage recovery. Extraction status and omissions must be recorded in the extracted inventory/readback before claiming the source is available as ordinary Git files. If an item is withheld because of size, binary format, private locators, possible credentials or duplicate historical packaging, inspect it privately from the original ZIP. No runtime integration, activation, deploy, production test or licence clearance is asserted by this source-library task.
