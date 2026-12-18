# Titan Shield — Upgrade Prompt

# Titan Zero Global Architecture Rules

This extension is part of the governed Titan Zero architecture. Preserve these boundaries:

- AI intelligence never directly mutates authoritative business state when a governed capability/Command Bus path exists.
- Intelligence, risk, assurance, autonomy, approval and execution remain separate concerns.
- Every significant action emits structured Signal telemetry and a traceable receipt.
- Use `tenant_company_id`, `trace_id`, `correlation_id`, `causation_id` and `root_causation_id` on durable cross-extension records/events.
- Do not store unrestricted hidden model reasoning; store structured decision rationale, reason codes, policy/evidence references and outcomes.
- Offline operation may reduce authority but must never increase it.
- External side effects must be idempotent.
- Preserve Installer 1.7.8 flat-root compatibility and Blueprint Manifest v2.2.
- Prefer shared contracts/adapters over importing another extension's internal implementation classes.

## Extension Mission

MISSION: Build Titan Shield as the quality, inspection, safety and compliance verification layer.

CONSUME: Vision capabilities, Knowledge Authority, Vertical Engine, Assurance, CRM and Interaction Engine through governed public contracts.

OWN: inspection definitions, completion verification, checklist compliance, before/after comparisons, structured findings, remediation/reinspection workflows, Shield finding closure and compliance evidence outputs.

## CURRENT v1.0.0-rc.2 PRODUCTION CANDIDATE

- Knowledge Authority binding: exact pins, jurisdiction/vertical applicability, durable receipts, required unresolved -> INCONCLUSIVE.

1. Versioned `InspectionDefinition` schema/registry and deterministic hashes.
2. Deterministic rule evaluation before AI Vision.
3. Evidence hashing/provenance manifests and durable evidence schema.
4. Durable inspection runs, item results and structured findings.
5. INFO/LOW/MEDIUM/HIGH/CRITICAL Shield-local severity separate from Titan Risk.
6. Human-review workflow and prepare-only remediation intents.
7. Signal/Risk/Assurance/Rewind-compatible integration receipts with full causal lineage.
8. Blueprint v4.2.0 Manifest v2.2 and governance-authority-constraint support.
9. Single-finding reinspection pinned to the original definition key/version/hash.
10. Append-only finding transitions and row-locked deterministic closure.
11. INFO/LOW/MEDIUM exact PASS may close; HIGH/CRITICAL remain held pending independent Assurance clearance.

## NEXT BUILDS

1. Normalized independent Assurance clearance callback for HIGH/CRITICAL closure.
2. Stable Command Bus execution adapter only after the owning engine publishes a real dispatch/execute contract.
3. Knowledge Authority rule resolution only after its public resolver exists.
4. AI Vision observations as bounded evidence inputs, never sole safety-critical closure authority.
5. Vertical pack provisioning through Forge/Nexus public contracts.
6. Final evidence/finding access-control and customer-redaction policy.
7. Inspection operations UI, SLA/performance instrumentation and live-host concurrency certification.
8. Bulk reinspection only after single-finding lifecycle proves stable in production.

## Universal Acceptance

- Installer/manifest validation passes.
- PHP syntax and standalone regressions pass.
- Tenant boundaries are explicit and concurrency-sensitive transitions use row locking.
- Cross-engine calls use public contracts/adapters.
- Significant states are traceable with root causation.
- No high-risk or authoritative mutation bypass is introduced.
