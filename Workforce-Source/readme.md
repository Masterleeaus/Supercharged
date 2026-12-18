# Titan Zero — Workforce, Assistant and AI Team donor recovery

**Purpose:** a developer's reference to the three owner-uploaded archives originally stored in this directory, their original responsibilities, reuse candidates, and a practical integration order for Titan Zero (formerly Supercharged). This is not an installer, runtime dependency, licence approval, or proof that a legacy agent is operational.

**Review baseline:** main commit `871943fc6f113ff698ec4822fe6d6ae03137f8d2`, 18 December 2026. Read [START_HERE](../START_HERE.md), [MVP scope](../docs/MVP_SCOPE.md), [unified intelligence architecture](../docs/UNIFIED_INTELLIGENCE_ARCHITECTURE.md), [Fabric development](../docs/FABRIC_DEVELOPMENT.md), and [the canonical donor registry](../docs/donors/) before changing production code. Existing scope documents may still say Supercharged; the single app is now Titan Zero. Do not resurrect separate donor applications, identity systems, providers, databases, or schedulers.

## Extracted source is now directly browsable

This owner-requested recovery adds **8,249 extracted reference files** to Git, consisting of 8,242 selected donor members and seven catalogue documents. These are real individual files, not ZIP placeholders. The three original recovery manifests report pre-screen inventory; the additional [publication screen](donors/PUBLICATION-SCREEN.json) records files withheld after stricter credential-pattern screening. Current folder counts supersede pre-screen counts. The source tree is deliberately separate from production application code.

| Directory | Contents |
|---|---|
| [catalogue/](catalogue/) | 146 agent definitions, capability registry/bindings, tier contract and historical certification/audit. |
| [donors/titan-ai-v1.5.4/](donors/titan-ai-v1.5.4/) | Persona, Assistant, memory, delegation and runtime source. |
| [donors/titan-ai-core-v0.5.0/](donors/titan-ai-core-v0.5.0/) | Shared AI core. |
| [donors/titan-workforce-v0.97.0/](donors/titan-workforce-v0.97.0/) | Workforce roles, governance, tools, workflows and native donor contracts. |
| [donors/titan-workforce-management-step45/](donors/titan-workforce-management-step45/) | Workforce management and provenance evidence. |
| [donors/titan-interaction-v10.12.0/](donors/titan-interaction-v10.12.0/) | Selected Interaction Engine reference source. |
| [donors/assistant-core4/](donors/assistant-core4/) | Historical Assistant and agent registry modules. |
| [donors/coordinated-runtime-pass7/](donors/coordinated-runtime-pass7/) | Agent Runtime and Chat Pro source, including skills, memory and channel adapters. |
| [donors/department-people/](donors/department-people/), [department-payroll/](donors/department-payroll/), [department-quality-compliance/](donors/department-quality-compliance/) | Department-specific sources. |
| [donors/department-finance/](donors/department-finance/), [department-governance/](donors/department-governance/) | Finance, ledger, command, governance, risk and shield source. |
| [donors/](donors/) | Additional autonomy, assurance, signal, trust, wisdom, model council, hierarchy and Gmail/Outlook sources. |

Read [RECOVERY-MANIFEST.json](donors/RECOVERY-MANIFEST.json), [DEPARTMENTAL-RECOVERY-MANIFEST.json](donors/DEPARTMENTAL-RECOVERY-MANIFEST.json), and [ADDITIONAL-RECOVERY-MANIFEST.json](donors/ADDITIONAL-RECOVERY-MANIFEST.json) for counts. For the canonical architecture JSON, the private source-locator field has been replaced with a neutral archive provenance note; agent definitions remain intact. Other imported files are selected UTF-8 text members from the original uploads. No runtime registration, installation, migration or activation is implied.

**Coverage boundary:** this is a curated source import, not a byte-for-byte expansion of every historical archive member. Vendor/build trees, opaque binaries, non-selected older variants, unsupported file formats (including some JS/TS), large members, private locators, path collisions and credential-pattern hits are not committed. Original archives were verified and are preserved by their immutable original Git commit and the owner's original copies. The original three ZIPs and identical duplicate under source/Workforce were removed from the working tree because the repository's no-committed-artifacts test forbids tracked archives. The unmerged recovery branch was rebuilt as a clean commit to keep held material out of the proposed main history. No main history was rewritten and no application tests were disabled.

## 1. Start here — archive identity and extraction

| Owner-uploaded archive | Bytes | SHA-256 |
|---|---:|---|
| Titan-Zero-Workforce-Source-Files.zip | 3,977,174 | a994cdd515fca342f8de43eb4cc077d2d0e32cea990538f4b1ab63e2a4cea68a |
| Titan-Zero-AI-Assistant-and-Runtime.zip | 6,581,942 | d84214cffaee57fd49afacbb88b65dfca7dbc39a912dddf56ce15407a8f7e651 |
| Titan-Zero-AI-Team-and-Departmental-Donors.zip | 20,312,946 | eb0c27bb8f433d0b1a4f0808027bf35389b96c9c3e1a34ed442fbfe007256ce5 |

The three local copies matched the uploaded Git blob hashes exactly. Recursive offline ZIP inspection traversed 105 archives and 18,978 non-directory entries, totalling 192,857,610 declared expanded bytes (includes nested containers, so not an installed footprint). A safe local review extraction wrote 18,791 files / 128,963,307 bytes, normalised 41 Windows-separator paths and held back 85 entries: 79 opaque lineage blobs, four case collisions, two credential-pattern or sensitive-filename matches. These are review holds, not confirmed leaked credentials. No donor code ran. No licence clearance or application runtime tests were performed.

**Publication boundary:** this repository is public. At the owner's direction, selected already-uploaded text source is now available as reference files; the remaining expanded raw material and detailed local inventory stay local. Pattern checks are limited and no comprehensive third-party licence clearance has been completed. Review source passports, licence/notices and credentials before further publication, adaptation or runtime use. Report suspicious secrets privately; if an actual credential is found, rotate it and arrange authorised history remediation. Do not paste matches in issues, logs or PRs. Do not force-add the ignored local output.

From the repo root, using Python 3.10+ and no third-party packages:

```sh
mkdir -p Workforce-Source/original-archives
for file in Titan-Zero-Workforce-Source-Files.zip Titan-Zero-AI-Assistant-and-Runtime.zip Titan-Zero-AI-Team-and-Departmental-Donors.zip; do
  git show 871943fc6f113ff698ec4822fe6d6ae03137f8d2:Workforce-Source/"$file" > "Workforce-Source/original-archives/$file"
done
python3 Workforce-Source/extract_workforce.py --source Workforce-Source/original-archives
```

This extracts into the ignored `Workforce-Source/extracted/` directory, one directory per outer archive, with each nested ZIP expanded into a separate `.zip.unpacked` directory. Original ZIP bytes remain unchanged in the local archive directory. The script checks pinned archive hashes, rejects unsafe paths and non-regular files, normalises legacy backslashes, bounds expansion and recursion, avoids collisions, holds back opaque .bin files and selected secret patterns, and writes a local EXTRACTION-REPORT.json with source-member provenance, size, SHA-256 and exclusions. It refuses an existing output directory; choose a fresh output with `--output` for repeat reviews. Do not interpret the limited pattern scan as a complete security audit. Never run legacy scripts or install dependencies from the review tree. Consult the original archive for a held member only after private review. The report is local-only and is not a licence or activation receipt.

## 2. Canonical workforce definitions — strongest data donors

Inside **Titan-Zero-Workforce-Source-Files.zip**, the root directory is `Titan-Zero-Workforce-Source-Files/`. The three canonical data files have candidate status despite historical certification receipts. Validate and adapt them; do not blindly replace current roles.

| Relative member | What is actually present | Suggested use |
|---|---|---|
| architecture/WORKFORCE-ARCHITECTURE.json | 146 agents, identity, domain, parent/child, pain/outcome, capabilities, authority, approvals, failure, evidence and behaviour; status CANDIDATE_AUTHORITY_PASS_04_CONVERGED | Import into an offline crosswalk against current role catalogue. Preserve stable IDs/aliases; select MVP roles only. |
| architecture/AGENT-CAPABILITY-BINDINGS.json | 2,932 bindings | Map legacy role capability to native typed capability ID; deny unbound tools. |
| architecture/CAPABILITY-REGISTRY.json | 900 capability records; PASS_03_NORMALIZED_CANDIDATE | Reconcile with canonical docs/donors/CAPABILITY_REGISTRY.json and native workforce registry; do not create a second authority. |
| architecture/PASS-12-HIERARCHY-CERTIFICATION.json | Historical 146-agent certification, zero duplicate IDs and broken parent refs reported | Re-run structural checks at the actual pinned artifact and on the native adapted graph. |
| architecture/PASS-06-COVERAGE-CLOSURE.json | Historical coverage receipt | Compare desired outcomes and pain coverage, not readiness. |
| contracts/AGENT-TIER-DEFINITION-CONTRACT.json | Four hierarchy classes, all start reactive, trust and authority gates, legacy five-tier plan | Preserve separation of role and granted authority; map old entitlements to CURRENT plans rather than importing historical pricing. |
| contracts/PASS-05-RECEIPT.json | Historical pass evidence | Provenance only. |
| contracts/Titan Zero Operations merged plan.docx | Departmental intake, compliance, fulfilment, handoff and supervisor roles | Derive workflow states and separation of duties; reconcile differing historical supervisor/manager terminology before implementation. |
| contracts/Pasted markdown(20260905-070358).md | Cleaning workforce, role definitions, teams, alerts, UI requirements | Optional industry profile and operational UX requirements; do not enable all cleaning specialists for every tenant. |
| project-records/{installation,installed-client,investigation,solution-engineering,workforce-management,workforce-manager}/ | MASTER-STATUS.json + MASTER-WORK-PLAN.md in each | Preserve original scope and intended responsibilities, not evidence of an available source build. |
| reference/WORKFORCE-CONVERGENCE-AUDIT.md | Historical 146 agents / 223 pain points; no unbound pain IDs reported | Coverage checklist, not proof of host workflow completion. |
| reference/ARCHITECTURE-ROADMAP.pre-goal41-embedded-workforce-2026-09-15.json | Earlier roadmap | Historical rationale; current MVP/issue scope takes precedence. |
| reference/CODE-DISCOVERY-LEDGER.json | Historical donor discovery receipts | Local research cross-reference; never publish private locators. |
| reference/SUBGOAL-CODE-MAP.json | Historical capability/work mapping | Identify source candidates, not deployment proof. |
| MANIFEST.json and README.md | Bundle provenance | Verify against source and current review, not self-authorising. |

Hierarchy: **Orchestrator (11) → Manager (12) → Specialist (51) → Worker (72)**. This is a responsibility and maximum-authority graph, not a requirement to run 146 LLM sessions. Orchestrator reconciles cross-domain outcomes; manager owns departmental outcomes and delegation; specialist investigates, recommends and verifies; worker performs bounded tasks through native tools. Every class starts reactive. Historical supervisor terminology must be explicitly mapped (not silently equated to Specialist). Runtime permissions must be the intersection of server-derived tenant/actor membership, current plan, role ceiling, earned trust, explicit grant, risk, approval, tool availability and current record state. No agent may approve its own consequential proposal; an independent reviewer or human must be selected when required. No self-granted promotion. Reject cycles, unknown IDs, duplicate IDs, cross-tenant edges and excessive delegation depth.

### Original software archives

| Member under archives/ | Reuse candidates | Target |
|---|---|---|
| Titan AI Workforce Master v0.97.0-alpha.83.zip (658 files) | System/Services/WorkforceAuthorityGraphValidator.php, WorkforceDelegationService.php, WorkforceFinalAuthorityGateService.php, WorkforceReviewerIndependenceService.php, WorkforceReviewerResolutionService.php, WorkforceActionReviewPacketService.php, WorkforceWorkItemOrchestrationGraphService.php, AgentRuntimeGateway.php, AgentTriggerSignalIngressService.php, ProactiveResponsibilityService.php | Native workforce catalogue, task graph, review and tool boundaries; adapt semantics, not PHP runtime. |
| Titan Workforce Management Master Step 45.zip (23 files) | Management contracts, policies and tests | Compare with controls, team, task board, metrics; retain missing constraints, not legacy implementation duplication. |
| Titan-Workforce-AgentRuntime-ChatPro-Chatbot-Coordinated-Pass7-Handoff(2).zip | Four-system coordinated handoff and five inner artifacts | Review event authority and runtime profile contract before any adapter. |

The v0.97 archive's resources/workforce/ directory is high-value data: role-definitions.json, role-responsibility-assignments.json, team-definitions.json, responsibility-definitions.json, executive-hierarchy.json, division-definitions.json, manager-delegation-coordination.json, work-item-orchestration-graph.json, customer-revenue-operations*.json, field-scheduling-resource-operations*.json, finance-control-commercial-intelligence*.json, people-payroll-operations*.json, provider-routing.json, provider-contract-reconciliation.json, signal-to-work-automation.json, mandatory-intelligence-preflight.json and their schemas. These are suitable sources for a typed crosswalk, outcome templates and parity tests. Historical executable actions must resolve to existing native tools and record owners.

Coordinated Pass 7 contains Titan-AI-Workforce v0.27.0-alpha.27, Titan-Agents v1.8, Titan-AI-Chat-Pro v4.4, Chatbot v6.14.0 Pass7 delta, Chatbot v6.14.0 Pass1–7 catchup delta, README and verification JSON. Historical trigger migration routes legacy schedules/webhooks/delayed jobs to a signal and then one workforce task; chat recipes are subordinate to a task. Reuse the single-trigger-authority principle, profile-binding contract, proposal boundary and independent receipts. Prefer v0.97 for newer workforce implementation; compare old versions only for missing behaviour. ChatPro and Agents contain further connector/add-on ZIPs: preserve them separately, not as installable plugins. Historical tests do not certify current TypeScript behaviour.

## 3. Assistant and runtime bundle — all 15 inner archives

All paths below are within Titan-Zero-AI-Assistant-and-Runtime.zip. Counts are first-level non-directory members, not unique or deployable source files. PHP/Laravel code, migrations and generated assets are reference only unless explicitly adapted and approved.

| Archive | Members | Reuse disposition and target |
|---|---:|---|
| core/Titan AI Master v1.5.4.zip | 354 | P0 Assistant personas, delegation, governed memory, deployment policies; port to server/intelligence and server/workforce/runtime. |
| core/Titan AI Core Master v0.5.0.zip | 121 | P0 Shared DTOs, orchestration contracts and deterministic planning; reconcile server/services/ai-runtime/contracts.ts and pipeline.ts. |
| core/Titan Autonomy Master v1.8.3.zip | 206 | P1 bounded initiative, trigger, risk and authority patterns; adapt existing scheduler/controls; predictive activation deferred. |
| core/Titan Interaction Engine Master v10.12.0.zip | 728 | P0 local intent, context, persona, offline TS and cognitive engine patterns; compare pinned existing port before adding code. Proprietary licence at reviewed pin; separate third-party notice. |
| core/Titan Model Council Master v1.0.0-rc.2.zip | 154 | P2 governed multi-model deliberation, arbitration and evidence; not an MVP requirement, single model default. |
| support/AI_Modules_Core4_PASS1-PASS3-Lineage-Recovery.zip | 471 | P0 assistant controllers, persona admin and agent registry from historical passes; port business behaviour, not controllers/database. |
| support/Titan AI Assurance Engine Master v2.3.3.zip | 269 | P1 evidence, verification, quality checks, fail-closed orchestration; compare evaluator.ts, guardrail.ts and review inbox. |
| support/Titan Signal Engine Master v0.20.0-rc.8.4.zip | 356 | P1 persistent event/work orchestration and trigger semantics; adapt native event ingestion/durable runner; no second scheduler. |
| support/Titan Trust Master v2.1.0.zip | 93 | P1 permission/trust policy and review contracts; reuse existing trust engine and controls. |
| support/Titan Wisdom Engine Master v0.3.2.zip | 129 | P2 outcome feedback and learning; shadow/evaluation only until #738. |
| connectors/AI-Agent-Gmail-Workforce-CONSOLIDATED-MASTER.zip | 33 | P2 draft/email actions, scopes, provider adapter ideas; no automatic send, preserve tenant OAuth. Legacy Windows separators normalised locally. |
| connectors/AI-Agent-Outlook-Workforce-CONSOLIDATED-MASTER.zip | 12 | P2 equivalent Outlook operations; native connector registry only. |
| connectors/Agent-04-Runtime-Availability-Handoff-Pass5-CONSOLIDATED-MASTER.zip | 8 | Five nested artifacts; inspect availability/fallback and handoff contracts; compare failover.ts and health.ts. |
| connectors/Agent-05-Production-Orchestration-Operations-v1.6-CONSOLIDATED-MASTER.zip | 7 | Five nested Knowledge Authority/Nexus/Rewind/Signal/Wisdom packages; reference provenance, restart, and coordination; do not reintroduce them as separate apps. |
| connectors/Agent-06-Autonomy-Tools-Vision-Forge-Pass6-CONSOLIDATED-MASTER.zip | 5 | Four nested artifacts; tool/vision/autonomy patterns; defer non-MVP surfaces and avoid arbitrary agent-generated code activation. |

### Specific Assistant entry points

In Titan AI v1.5.4, inspect System/Governance/Personas/PersonaAssignmentService.php and OperatingPersona.php; System/TitanAI/Deployments/AssistantDeploymentResolver.php; System/TitanAI/Runtime/FiveTierOrchestrator.php, AssistantDelegationGraph.php and AssistantChainPlanner.php. PersistentMemoryService.php and MemoryGovernanceService.php are memory candidates. System/AI/Tier2/Assistants/ includes IntelligentInvoicingAssistant, FieldServiceAnalyticsAssistant, SafetyComplianceAssistant, RoutePlanningAssistant, IntelligentEmergencyResponseAssistant, PredictiveMaintenanceAssistant, IntelligentRecurringServicesAssistant and IntelligentQualityAssuranceAssistant. Treat them as bounded domain skills/templates rather than separate always-running assistants. Historical emergency/financial/safety behaviours require domain review; no automated high-impact authority.

In AI Modules Core 4, examine PASS1 and PASS2/TitanZero/Http/Controllers/AIAssistantController.php and SuperAdmin/PersonasController.php plus TitanCore/Services/AgentRegistryService.php. Pass numbering is lineage, not a guarantee that latest contains every earlier behaviour. Diff relevant methods and tests against one baseline before reusing. Do not port raw web controllers or bypass server membership.

Interaction Engine: System/Engines/HumanInteraction/Implementations/PersonalityEngine.php, System/LocalIntelligence/Persona/BehavioralDriftTracker.php, KeywordTriggerExtractor.php and PersonaSignalAnalyzer.php, resources/ts/offline/persona-drift.ts are candidate patterns. Do not activate hidden behavioural profiling or auto-personality changes. Use explicit, editable persona preferences; never confuse persona text with permission. Existing engine NOTICE/licence review remains authoritative.

## 4. Departmental bundle — all 10 inner archives

| Archive under teams/ | Members | Recommended use |
|---|---:|---|
| Agent-02-Finance-Execution-Interaction-Pass5-CONSOLIDATED-MASTER.zip | 9 | Five nested artifacts: finance interaction and authority; map read/draft/reconciliation to canonical invoices and payments, not a duplicate ledger. |
| Agent-03-Governance-Risk-Assurance-Pass5-CONSOLIDATED-MASTER.zip | 7 | Five nested artifacts: governance/risk/assurance contracts and receipts; adapt approval, review and risk logic without new authority. |
| Titan-AI-Workforce-Step01-Canonical-Product-Definition-FROZEN.zip | 7 | Historical workforce product boundary; retain role identity/tenant distinctions, not obsolete plan/product names. |
| Titan-AI-Workforce-Step02-Authority-Hierarchy-FROZEN-CUMULATIVE.zip | 11 | Authority graph, separation of responsibility; compare latest v0.97 and canonical architecture. |
| Titan-AI-Workforce-Step03-Tenant-Isolation-Rules-FROZEN-CUMULATIVE.zip | 16 | Tenant scoping and denial invariants; port test scenarios to server-derived company context and RLS. |
| Titan-Payroll-CONSOLIDATED-UNION-MASTER-v0.1.0-rc.2-Workforce31.zip | 1,027 | 534 PHP members including historical duplicates; payroll workflow proposals and calculations. Post-MVP; verify law, tax and permissions with specialists; no autonomous payroll. |
| Titan-People-CONSOLIDATED-UNION-MASTER-v1.0.0-rc.1-Workforce31.zip | 248 | 199 PHP members; people/HR onboarding, responsibilities, tools and signals. Post-MVP; staff assignment may inform Operations but HR data stays restricted. |
| Titan-Quality-Compliance-Team-CONSOLIDATED-UNION-MASTER-v0.8.0-Pass8.zip | 2,446 | 2,072 PHP members plus nested vendor/dependency archives. Quality/compliance and independent assurance patterns; inspect TitanZeroAssurance/Services/AssuranceOrchestrator.php and historical tests. Do not import vendor trees. Credential-pattern and certificate filename review holds exist. |
| Titan-Zero-31-Provider-Workforce-v0.77-v0.82-Lineage-Recovery.zip | 13 | Six nested historical orchestrator archives, with knowledge uncertainty, reviewer independence/resolution, structured action packets and processing hardening. Use only gaps in latest v0.97, not six parallel runtimes. |
| Titan-Zero-Workforce-PASS07A-to-PASS12A-LINEAGE-RECOVERY-v2.zip | 87 | 79 content-addressed opaque .bin members and eight JSON manifests. Opaque blobs excluded from automatic extraction; private, manifest-driven recovery only. Do not rename binaries as source or execute them. |

## 5. Actual Titan Zero integration map

The current repository already contains a native Node/TypeScript/React/PostgreSQL runtime, Drizzle, OpenAI/VoltAgent dependencies, capability registry, role catalogue, scheduler, store, approvals and workforce UI. Reuse them rather than introducing a parallel PHP service.

| Outcome | Current native paths observed | Donor use |
|---|---|---|
| Shared AI runtime [#710](https://github.com/Masterleeaus/Titan-Zero/issues/710) | server/services/ai-runtime/{contracts,types,pipeline,company,tools,evaluator,guardrail,failover,retrieval,citation}.ts; server/workforce/runtime/{model-provider,tenant-model-provider,model-draft-config,budgets,pg-budgets,redact,model-policy-env}.ts | Typed provider boundary; use AI Core, runtime availability handoff, limited fallback; one provider and per-company budget in MVP. |
| Reactive Assistant [#474](https://github.com/Masterleeaus/Titan-Zero/issues/474) | server/intelligence/{assistant-business-read,assistant-customer-read,prepare-request,exact-intent-match,resolve-fact,context-cache,read-catalogue,best-action}.ts; server/workforce/runtime/{agent-memory,knowledge-retrieval,tool-registry,compose,run}.ts | Persona and deployment contract, canonical read/draft, explicit memory consent/retention, safe tools. Prefer exact intent and fresh facts; ask for missing inputs. |
| Agent Teams [#489](https://github.com/Masterleeaus/Titan-Zero/issues/489) | server/workforce/catalogue/{role.schema,loader,validate,tool-access,prompt-version,tier-migration}.ts; server/workforce/capabilities/{registry,assign,mvp-teams,team-permissions,team-approval-authority-store,team-approval-decisions,proactive}.ts; capabilities/teams/; runtime/team.ts | Map the 146 catalogue and 2,932 bindings to selected native roles and eligible tools. Preserve stable identities and actual role validation. |
| Chain of command | server/workforce/runtime/{review-inbox,always-approval,controls,controls-pg,action-journal-pg,idempotency,unknown-outcomes,recovery,pg-store,tier-permissions}.ts | Adapt review independence, bounded delegation, action packets, receipts and safe failure. Never allow an agent to invent authority. |
| Smart Tasks [#613](https://github.com/Masterleeaus/Titan-Zero/issues/613), [#722](https://github.com/Masterleeaus/Titan-Zero/issues/722), [#732](https://github.com/Masterleeaus/Titan-Zero/issues/732) | server/workforce/smart-tasks/{templates,definition-shape,definition-store,validate,runner,durable-runner,durable-claims,triggers,actions,business-actions,approval-binding,completion-sweep}.ts | Use workforce outcome templates, event/claim semantics and dependency gates. Three original templates plus safe Job Completion MVP. |
| Decision & Interaction [#735](https://github.com/Masterleeaus/Titan-Zero/issues/735), [#736](https://github.com/Masterleeaus/Titan-Zero/issues/736), [#737](https://github.com/Masterleeaus/Titan-Zero/issues/737) | server/engines/decision/{index,desk-adapter}.ts and src/; server/engines/interaction/desk-adapter.ts and offline/; server/intelligence/ | Compare existing typed ports, only recover missing tested behaviour. Decision recommends or abstains, never mutates; Interaction resolves before any bounded model fallback. |
| Event/recovery | server/workforce/runtime/{scheduler,reconcile-schedule,provider-idempotency,run,store,health,completion-report,activity-feed}.ts | One scheduler/trigger authority; signal → durable claim → governed action → receipt. |
| Workforce UI | client/src/pages/workforce/{Roster,Hierarchy,AgentDetail,Controls,TaskBoard,Tasks,RunHistory,Usage}.tsx | Display actual hierarchy, active vs unavailable roles, assignments, approval state, reasons, budgets and real outcomes. No fake AI activity or vanity metrics. |
| Adaptive intelligence [#738](https://github.com/Masterleeaus/Titan-Zero/issues/738) | runtime/{predictive-staging,shadow-changes,shadow-routes,shadow-store-pg,workforce-metrics}.ts | Defer autonomous learning; use scoped shadow proposals and verified outcomes. |

Paths were confirmed present at the review baseline; this is a proposed mapping, not a line-by-line parity certification. Check actual exports, consumers, routes, data, issue ownership and current main before modifying any path. Check the linked issue tracker and active ownership before starting any implementation.

## 6. Recommended launch teams (not a new catalogue)

The current MVP explicitly includes Sales, Operations and Finance Administration only. Growth and Customer Service beyond the core workflows, HR/payroll, cross-domain orchestrators, bulk outreach, voice and advanced learning remain deferred under #637. Select roles by outcome and map their canonical IDs against current role files; do not make up IDs or activate all 146.

| Team | Manager outcome | Specialists | Bounded worker tasks | Safety boundary |
|---|---|---|---|---|
| Sales | Convert suitable enquiries to accepted quotes and bookings | Lead triage, quote readiness, booking availability | Gather missing details, read slots, draft quote/follow-up, create approved booking via existing service | Never invent prices, availability or discounts; consent and approval for external contact. |
| Operations | Fulfil accepted jobs on time with safe capacity | Scheduling, assignment, exception recovery, completion quality | Read job/roster, propose assignment or reschedule, collect evidence, draft customer update | Canonical capacity, staff permissions, fresh job state, idempotent assignment; parent job completion distinct from visit completion. |
| Finance Administration | Accurate invoices and payment status | Invoice readiness, reconciliation, overdue follow-up | Prepare invoice/draft reminder, read outstanding amounts, verify receipts | Separate subscription billing; no bank transfer/refund/payroll/tax authority; approval and existing ledger/payment invariants. |

One platform Assistant is user-directed and can compose permitted read or draft skills without launching a team. Team initiative means event/goal-driven proposal generation within entitlement and budgets, not autonomous writes. Smart Tasks are deterministic-first, not LLM roleplay. No user-facing model call for supported deterministic actions; real model fallback only for ambiguity or drafting. Tier mapping: Free = Smart Tasks; Assistant = reactive user-directed; Team = proactive proposals/coordinated work within current authority. Historical five-tier/four-class distinctions stay internal capability/authority semantics and do not override current product policy.

### Proposed common request path

```
UI / approved event
 -> verified actor + company + role/entitlement
 -> native canonical facts + record revision
 -> exact intent / registered capability / deterministic decision
 -> if necessary: minimal redacted model request, budget and time limit
 -> typed proposal + outcome/risk + evidence + idempotency key
 -> validate fresh authority + approval/consent + native domain invariants
 -> native transactional service (one canonical record owner)
 -> journal/receipt + completion/failure/unknown outcome
 -> team handoff or human escalation (if policy permits)
```

The persona may guide tone, scope and question order but cannot grant tools, permissions or plan upgrades. Persist memory only when purpose-bound, scoped, minimised, inspectable and deletable; never persist secrets or cross-tenant memory. Prevent prompt injection in retrieved content and provider results. Assistant never executes arbitrary generated code, and agents never call raw database/provider writes outside the native service boundaries.

## 7. Implementation sequence and deliverables

**Phase A — inventory and gap crosswalk.** Run the existing Fabric registry CLI and local ZIP preflight from docs/FABRIC_DEVELOPMENT.md. Obtain owner-reviewed source passport and per-package licence. Compare actual TypeScript source, current role catalogue, donor registry and open issues. Map each selected donor role ID, parent, team, outcomes, authority and capability to native role, canonical capability ID, actual tool handler, mounted caller and test. Mark every row reuse / adapt / already present / historical / blocked / defer, with exact source path/hash, evidence, dependency, issue and rationale. Reject unknown/malformed fields and duplicate/cyclic graph; no blind bulk ingestion. Report source data counts vs mapped, runnable, reviewed and deferred separately.

**Phase B — Assistant vertical slice (#474/#710/#735–#737).** Reuse the existing assistant route and UI. Define explicit versioned business persona, draft-only by default, business context, permission intersection, structured slot extraction and deterministic read/recommend path. Only missing language interpretation goes through shared model runtime with redaction, token budget, timeout and strict schema. Wire selected Assistant skills to actual services. Test supported deterministic questions with zero model calls, one bounded fallback, no-provider mode, stale facts, missing inputs, prompt injection, cross-company denial, memory retention and draft approval. Verify real mounted user journey, not test-only helper.

**Phase C — MVP Team hierarchy (#489).** Select Sales, Operations and Finance Administration outcomes. Seed stable role definitions from validated crosswalk into existing loader and registry. Use native team objective and priorities, deterministic eligible action ranking, scoped delegation, bounded handoff and independent review. Manager must not act as an unchecked worker; worker must not self-approve; no cyclic handoff or duplicate effect. Map tool permissions through runtime registry, existing entitlement/approval and company context. Add team/agent UI views to existing workforce screens if missing, not parallel dashboards. Verify each team on actual native business records and show clear blocked reasons for absent dependencies.

**Phase D — Smart Tasks and event ownership (#613/#722/#732/#733).** Reuse four launch outcomes, version definitions, native schedules and durable claims. Test event replay, cross-task effect dedupe, failed-step restart, stale record revision, no duplicate invoice, unsupported timesheet step disabled and company setup idempotent. Keep free operation practical and costs low; no per-record model loop. Use existing onboarding settings, no extra mandatory AI credentials.

**Phase E — Governance and reliability.** Adapt selected v0.97 and governance/trust/assurance behaviours as typed guards, never as a second policy engine. One shared action packet and journal; reject unknown outcome rather than automatically retrying a possible external mutation. Cover approvals expiry/revocation, evidence hash changes, independent reviewer, no provider or permission, scheduler recovery, bounded retries, audit receipts and two-company negative tests.

**Phase F — Post-MVP extension.** Only after current release gates and scope approval: Growth/Customer Service, HR/payroll, quality compliance, mail/voice/channel connectors, model council, historical verticals, predictive watches, feedback and autonomy. Start with read/draft proposals; each new connector gets explicit OAuth scopes, consent, tenant binding, revoke/replay handling and tests. Model Council must have explicit budget and measured benefit. Do not treat dormant donor code as enabled functionality.

## 8. Acceptance checklist and no false completion

- Exact donor archive and selected member hashes; source passport, licence/notices and private secret scan approved; no further unreviewed raw donor publication; full source passport and licence clearance before adaptation.
- Native catalogue validates unique IDs, graph and tool bindings; all unbound roles remain unavailable. 146 historical definitions are reference inventory, not a deployed agent count.
- All production changes use server-derived company/actor, native permissions, row scoping, approvals and canonical transactions. Tenant isolation includes provider credentials, scheduled work, memory and notifications.
- Assistant performs real native reads/drafts, preserves no-provider core journey, proves zero calls on deterministic paths and one bounded fallback where configured.
- Each of three MVP Teams produces a traceable outcome on actual seeded disposable-tenant records; proposals, approval, handoff, failure and completion receipts visible in native UI.
- Deterministic Smart Tasks repeat safely; stale approval/consent blocks; no duplicate external message, quote, invoice or payment effect.
- Run affected unit/contract tests, original donor parity fixtures where lawful, mounted integration and two-company negative tests, focused typecheck, Fabric suite and full required CI on exact PR head. Example repository commands in FABRIC_DEVELOPMENT.md; use Node >=22.13 and approved disposable databases. Do not use db:push or production migrations.
- Keep all excluded capabilities disabled until canonical dependencies exist. Reconcile existing issues rather than creating duplicate tasks; no self-merge. Document source pin, actual production caller, expected and observed results, gaps and rollback.
- This recovery pass is **source inspection + local extraction + selected reference-source publication + integration documentation only**. It has not installed a provider, imported roles into production, activated a team, passed app tests or released the platform.

## 9. Open questions before porting

1. Which exact legacy roles are already represented by current native catalogue and which MVP outcomes lack handlers?
2. Do the candidate binding and registry versions agree with the latest current capability registry and runtime tool permissions?
3. Which historical contracts describe outdated entitlement, duplicate authorities, or unsupported third-party services?
4. Which code is owner-authored, which requires third-party permission/notices, and which source must remain private?
5. Can each proposed use be demonstrated through an actual canonical route/UI/workforce tool with zero-token baseline, bounded fallback, tenant-safe receipts and denial tests?

Do not rebuild a verified working native capability because a donor has a similarly named class. Prefer selective behaviour reuse, one canonical implementation, and evidence from a real workflow.
