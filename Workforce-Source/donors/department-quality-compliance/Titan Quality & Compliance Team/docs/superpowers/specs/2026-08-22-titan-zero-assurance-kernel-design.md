# Titan Zero Quality, Compliance & Assurance Kernel — Design

## Purpose

Create one canonical, company-scoped assurance substrate for quality, complaints, evidence, audit and compliance modules before donor convergence or Workforce autonomy is enabled.

## Non-negotiable invariants

- `company_id` is the sole canonical company/tenant boundary.
- Background jobs, queues, schedules and AI/Workforce actions must carry explicit company execution context; they must not depend on an authenticated web user.
- Missing company context on company-scoped QualityControl reads fails closed; company-scoped writes without a resolvable company fail explicitly.
- A user ID is never substituted for `company_id`.
- Every autonomous/governed action can carry correlation, causation and idempotency identifiers.
- Medium, high and critical risk actions require approval unless a future explicit policy says otherwise; missing capabilities block execution.
- Evidence and audit references are company-bound and cannot be silently crossed between companies.
- The kernel remains framework-light; Laravel integration is confined to the service provider and optional bridges.

## Components

1. `CompanyExecutionContext`: immutable actor/company/correlation context.
2. `ExecutionContextStore`: request/job scoped holder with `runWith` restoration semantics.
3. `SignalEnvelope`: normalized signal contract with subject, actor, correlation, causation, idempotency, evidence and metadata.
4. `EvidenceRef`: immutable addressable evidence reference with hash/URI metadata.
5. `AssuranceFinding`: canonical quality/compliance finding contract.
6. `WorkItemRequest`: canonical governed work request contract for later Titan AI Workforce adapters.
7. `AuthorityPolicy` / `AuthorityDecision`: deterministic default risk and required-capability gate.
8. `CapabilityDefinition` / `CapabilityRegistry`: normalized module capability registration and duplicate protection.
9. `AuditEvent`: canonical action/result/evidence audit envelope.
10. QualityControl bridge: use Titan Zero execution context first, authenticated `company_id` only as web fallback, and fail closed when neither exists.

## Pass 1 scope

This pass establishes the contracts and one QualityControl tenancy bridge. It intentionally does not merge CleanQuality/Inspection, repair ComplianceIQ/TitanTrust, or replace complaint/audit modules; those are subsequent convergence passes.

## Verification

- Standalone behavioral tests cover all framework-light kernel contracts.
- New/modified PHP files lint cleanly.
- QualityControl source invariant test proves the new execution-context bridge and fail-closed behavior are present.
- Whole-package PHP lint is re-run and compared with the 29-file legacy baseline; Pass 1 must introduce zero new parse failures.
