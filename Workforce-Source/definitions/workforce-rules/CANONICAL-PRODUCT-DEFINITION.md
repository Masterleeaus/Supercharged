# Titan AI Workforce — Canonical Product Definition

**Status:** FROZEN CANONICAL TARGET  
**Scope:** Step 01 — Freeze the Canonical Product Definition  
**Canonical product:** Titan AI Workforce Platform

## 1. Product Definition

Titan AI Workforce is one integrated platform for investigating a business, designing its target digital operating model, installing a company-specific Advanced Intelligence workforce, operating that workforce across the customer's systems and channels, and continuously improving the deployment.

The canonical platform is composed of:

1. **Laravel Base Platform**
2. **Shared Runtime & Contracts**
3. **Titan AI Workforce System**
4. **Four canonical PWAs**
5. **Browser Runtime + Browser Adapters**
6. **Channel Adapters**
7. **Commerce & Integration Adapters**
8. **Titan God Mode Control Plane**
9. **Investigation, Solution Engineering, Installation and Continuous Improvement crews**
10. **Company-specific installed AI workforce deployments**

No single UI, browser, extension, PWA, channel, integration, Laravel module, AI worker or external provider is the product boundary.

---

## 2. Core Architectural Invariants

### 2.1 Canonical company boundary
`company_id` is the sole canonical company/tenant boundary for all company-scoped runtime state, authorization, data access, projections, tasks, workforce members, knowledge, integrations and execution.

Legacy identifiers such as `tenant_id`, `tenant_company_id` or similarly named fields may exist only inside compatibility adapters. They must normalize from trusted `company_id` before authorization or execution and must never form an independent authority boundary.

### 2.2 Titan God Mode
**Titan God Mode** is the singular highest-authority builder/control-plane role.

It:
- belongs to the platform builder alone;
- is not a company/tenant role;
- is non-delegable;
- cannot be inherited;
- cannot be granted by client owners, super admins, administrators or support users;
- cannot be acquired through role promotion, subscription, configuration, workforce activation or tenant administration;
- controls platform-building, investigation, deployment engineering, global workforce templates, cross-client tooling, recovery and system evolution;
- must be isolated from normal company permissions and audited as an exceptional control-plane authority.

Titan God Mode must never be confused with:
- client Business Owner;
- tenant Super Admin;
- platform support administrator;
- staff manager;
- human worker;
- AI workforce manager;
- AI worker;
- customer user.

### 2.3 Workforce ownership
Titan AI Workforce owns the **digital organisation**:
- intrinsic role catalogue;
- divisions;
- teams;
- reporting relationships;
- responsibilities;
- routines;
- councils;
- decision rights;
- delegation;
- handoffs;
- escalations;
- workforce tasks/work items;
- staffing policies;
- workforce planning;
- performance and organisational health;
- capability bindings.

Domain/platform extensions own their authoritative capabilities, data, tools, event schemas and mutations. Workforce binds those capabilities into roles; it does not create duplicate domain authorities.

### 2.4 Consequential execution
No AI worker, manager, PWA, browser adapter, channel adapter or integration adapter may bypass the governed execution path.

Canonical pattern:

`intent/observation -> work item -> proposal -> risk -> assurance -> governance -> autonomy -> governed command/execution -> authoritative receipt -> verification -> audit/rewind/outcome learning`

### 2.5 Historical recovery
The master platform is assembled from all relevant historical versions and iterations. Newest does not automatically mean most complete.

A historical version cannot be discarded as superseded until unique:
- source code;
- workers/roles;
- prompts;
- tests;
- migrations;
- schemas;
- integrations;
- UI;
- assets;
- diagnostics;
- configuration;
- workflows;
- documentation;
- recovered fixes

have been harvested, intentionally rejected with evidence, or verified present in a canonical master.

---

## 3. Canonical Platform Components

### 3.1 Laravel Base Platform
The Laravel base application is the canonical server-side platform host and shared authority/runtime environment.

It provides:
- identity and sessions;
- companies and membership;
- permissions and entitlements;
- workforce persistence;
- APIs;
- provider/extension lifecycle;
- integration state;
- queues and schedulers;
- audit/receipts;
- deployment state;
- knowledge references;
- governance integration;
- shared business capability access;
- installation/upgrade/migration framework.

It must not become a monolith that absorbs independent domain authorities simply for convenience.

### 3.2 Shared Runtime & Contracts
The shared contract layer defines stable types and interfaces for:
- ActorIdentity
- CompanyContext
- AppSurface
- InteractionContext
- Capability
- Permission
- Entitlement
- Autonomy
- Risk
- Assurance
- Evidence
- Provenance
- WorkItem
- WorkforceTask
- ActionProposal
- DecisionPacket
- Command/ExecutionReceipt
- Audit/Rewind reference
- Signal/Event
- Projection
- OfflineQueueItem
- ProviderContribution
- InterfaceContribution
- PresentationContribution
- VisualContribution
- IntegrationAdapter
- DeploymentPackage

Shared contracts belong in shared runtimes/Core rather than being duplicated separately across apps.

### 3.3 Titan AI Workforce System
Titan AI Workforce is the organisational operating system for both:
1. the platform-builder investigation/deployment workforce; and
2. company-specific installed workforces.

The system includes:
- intrinsic role catalogue;
- workforce members;
- divisions/teams;
- reporting graph;
- managers/specialists/action workers;
- work queues;
- proactive routines;
- workload/capacity;
- RACI and decision rights;
- handoff/delegation;
- councils;
- workforce planning;
- performance;
- health;
- control room;
- recovery states;
- capability bindings.

The mature recovered catalogue currently includes at least 111 canonical roles and is treated as a recovery baseline, not an upper limit.

---

## 4. Four Canonical PWAs

### 4.1 Titan Hub — Customer PWA
Audience: customers of a company using Titan.

Primary responsibilities:
- enquiries;
- service requests;
- bookings;
- quotes;
- approvals;
- customer communications;
- job/service status;
- documents;
- invoices/payments;
- support;
- service history;
- restricted AI-assisted interactions.

It never inherits internal staff or AI workforce authority.

### 4.2 Titan Zero — Business Owner / Management PWA
Audience: client business owners and authorised management.

Primary responsibilities:
- operating command centre;
- approvals;
- CRM/revenue;
- jobs/operations;
- finance visibility;
- human workforce;
- installed AI workforce oversight;
- alerts;
- recommendations;
- business performance;
- environmental performance;
- system/company configuration;
- exception management.

A client Business Owner controls their own company. They do not receive Titan God Mode.

### 4.3 Titan Go — Human Worker PWA
Audience: workers/staff performing company work.

Primary responsibilities:
- schedules;
- jobs/work orders;
- routes;
- work instructions;
- checklists;
- photos/evidence;
- signatures;
- safety/compliance;
- messaging;
- offline work;
- contextual Advanced Intelligence assistance.

Titan Go is designed for deep offline/local-first field operation where required.

### 4.4 Titan Workforce — AI Crew PWA
Audience:
- AI workforce crew;
- authorised workforce supervisors;
- Titan God Mode through a separately isolated owner/builder surface.

Primary responsibilities:
- missions;
- investigations;
- cases;
- observations;
- evidence;
- findings;
- tasks;
- worker collaboration;
- capability execution;
- installation/deployment work;
- escalations;
- receipts;
- workforce health;
- performance.

#### Titan God Mode surface
Titan God Mode is hosted as an isolated control-plane mode within/alongside the Workforce experience, but it is not a normal tenant role.

It provides:
- investigation command;
- cross-client deployment tooling;
- global worker catalogue/template management;
- solution architecture;
- installation design;
- integration engineering;
- release/recovery tooling;
- platform-wide diagnostics;
- controlled cross-company support/inspection with explicit scoping and audit;
- canonical product evolution.

---

## 5. Browser Runtime Architecture

The current Chrome extension is a **base implementation**, not the product boundary.

Canonical structure:

`Browser Core Runtime -> Browser Adapter`

Initial adapters:
- Chrome
- Firefox

Planned/compatible adapters:
- Edge/Chromium derivatives
- Safari where technically possible
- enterprise-managed browser hosts
- embedded webviews or future browser surfaces

The Browser Core Runtime should recover useful Codee and Titan extension functionality including:
- managed conversation orchestration;
- tab/navigation identity;
- conversation identity guards;
- reliable multi-step plans;
- dispatch/recovery;
- diagnostics;
- browser automation;
- installation assistance;
- provider/channel interaction;
- local context;
- secure communication with Titan platform APIs.

Browser-specific APIs must remain inside adapters.

---

## 6. Channel Adapter Architecture

Channels are delivery/execution surfaces, not independent business authorities.

Canonical channel adapter examples:
- WhatsApp
- SMS
- Email
- web chat
- voice
- social messaging
- future messaging surfaces

Every adapter must resolve:
- actor;
- company;
- channel identity;
- capability;
- permission;
- approval/autonomy requirements;
- idempotency/correlation;
- evidence/provenance;
- authoritative receipt where an action is executed.

---

## 7. Commerce & Integration Adapter Architecture

Commerce and external-system integrations connect external platforms into Titan through governed adapters.

Initial priority:
- Shopify

Target adapter families include:
- WooCommerce;
- Amazon;
- eBay;
- Etsy;
- accounting systems;
- payment providers;
- CRMs;
- calendars;
- file/storage providers;
- communications systems;
- workforce systems;
- business software;
- future partner APIs.

Adapters may translate data/contracts but may not create hidden duplicate authorities.

---

## 8. Two Workforce Modes

### 8.1 Investigation & Transformation Workforce
Controlled through Titan God Mode.

Purpose:
- inspect the business;
- map people/processes/systems;
- gather evidence;
- identify inefficiency;
- identify lost revenue;
- assess finance/cash flow;
- assess workforce/capacity;
- assess customers/revenue journey;
- assess technology/integration readiness;
- assess safety/compliance;
- assess environmental performance;
- identify opportunities;
- design target operating model.

This crew is part of the builder's delivery capability and is not the client's normal installed workforce.

### 8.2 Installed Business Workforce
Generated/configured from the investigation.

Purpose:
- operate inside the client business;
- work with human staff;
- use company-authorised systems/channels;
- handle permitted operational responsibilities;
- escalate decisions;
- produce evidence and receipts;
- continuously improve the company within governance boundaries.

The installed workforce is company-scoped by `company_id`.

---

## 9. Installation Lifecycle

Canonical lifecycle:

1. Prospect / business selected.
2. Titan God Mode opens an investigation mission.
3. Investigation Workforce maps business, systems, people, risks and opportunities.
4. Evidence is collected and structured.
5. Solution Engineering Workforce creates the target operating model.
6. Workforce Compiler selects/configures roles and capabilities.
7. Integration readiness and permissions are validated.
8. Deployment package is generated.
9. Installation Workforce connects systems/channels/devices.
10. Simulation/tests run.
11. Required human/client approvals are captured.
12. Company workforce is activated.
13. Client uses Titan Zero, workers use Titan Go, customers use Titan Hub.
14. Installed AI crew operates through Titan Workforce runtime.
15. Continuous Improvement Crew monitors outcomes and proposes changes.
16. Titan God Mode maintains platform-level templates, diagnostics, recovery and upgrades.

---

## 10. Authority Hierarchy

Canonical conceptual hierarchy:

1. **Titan God Mode** — singular builder/platform-owner control plane.
2. **Platform Administration / Support** — bounded operational platform roles.
3. **Client Business Owner** — highest normal authority inside one `company_id`.
4. **Client Administrators / Managers** — delegated company authority.
5. **Human Staff / Workers** — role-scoped company authority.
6. **Customer Users** — customer-scoped access.
7. **AI Workforce Managers / Specialists / Action Workers** — capability- and autonomy-scoped digital workforce identities.
8. **Service / Integration Identities** — narrowly scoped technical actors.

This hierarchy does not imply that lower actors may be promoted into Titan God Mode.

---

## 11. Titan Apps Suite Relationship

The canonical Titan Apps Suite remains:
- Titan Apps: Zero
- Titan Apps: Go
- Titan Apps: Hub
- Titan Apps: Core
- Titan Apps: Builder
- Titan Apps: Interface Runtime
- Titan Apps: Interaction Engine
- Titan Apps: Visual Runtime

The Suite is an ownership/development boundary, not an isolation boundary.

The AI Workforce platform consumes these shared application/runtime capabilities through stable public contracts.

---

## 12. Naming

"AI" remains the product abbreviation, but in Titan product language AI refers to **Advanced Intelligence**.

Canonical product family:
- Titan AI Workforce
- Titan Zero
- Titan Go
- Titan Hub
- Titan Workforce
- Titan God Mode
- Titan Browser Runtime
- Titan Channel Adapters
- Titan Commerce/Integration Adapters

Legacy names remain compatibility aliases only where required.

---

## 13. Step-01 Freeze Decision

This document freezes the target architecture for subsequent consolidation passes.

Future work may refine implementation details, but may not silently:
- introduce a second company boundary;
- downgrade Titan God Mode into a tenant role;
- turn Chrome into the permanent platform boundary;
- merge the four PWAs into one undifferentiated permission surface;
- allow Workforce to duplicate authoritative business domains;
- allow channel/integration adapters to become authorities;
- discard historical software without unique-delta recovery;
- bypass governed execution for consequential AI actions.

Any intentional change to these invariants requires an explicit canonical architecture revision.
