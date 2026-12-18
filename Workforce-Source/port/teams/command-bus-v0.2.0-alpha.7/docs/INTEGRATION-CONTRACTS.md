# Integration Contracts

## Domain adapters
Domain extensions register `CommandAdapterContract` implementations into `CommandAdapterRegistryContract`. Adapters receive `CommandContext`, `CommandRequest` and deterministic `operation_id`, must enforce their own domain invariants/idempotency, and return a verified domain receipt reference.

## Titan Risk
The host binds `CommandRiskGateContract` to the authoritative Titan Risk integration. `assess()` returns a `RiskDecision` containing allow/deny, durable decision reference, risk class, optional normalized score (0..1), required control identifiers and a machine reason code. The Command Bus does not infer missing risk evidence.

## Governance
`CommandGovernanceGateContract::evaluate()` receives the trusted context, command request and the accepted current `RiskDecision`. Governance may impose stricter controls or deny execution; it may not convert an explicit Risk denial into permission because denied Risk decisions never reach Governance.


## Pass 10 — Assurance / Shield boundary
Mutation dispatch now requires an authoritative Assurance/Shield decision after Titan Risk and before Governance. The default bridge is fail-closed; no local assurance or Shield policy is inferred. Accepted evidence is durable and is passed into Governance, receipts, and outcome Signals.


## Pass 11 — Titan Autonomy integration

Command dispatch now resolves earned autonomy after Risk and Assurance and before Governance. Autonomy is capability/workflow-specific evidence, never a caller-selected permission. When `require_autonomy=true`, unavailable, denied, or malformed autonomy evidence fails closed before Governance or domain execution. Successful decisions preserve `autonomy_reference`, `autonomy_level`, `autonomy_workflow`, and evidence references in receipts and Signal telemetry.
