# VoltAgent Gate G5: security review of W1, W2 and W9

Issue #389. Date: 2026-12-13. Reviewed at `main` 9378273 plus the batch 3 change below. Scope: tenancy, secrets, redaction and approval bypass in the agent bridge (W1), the approval workflow (W2) and the internal MCP registry (W9). This is a code review backed by tests. It is not a penetration test, and none of these modules is mounted on a route yet (every `VOLTAGENT_*` flag is off by default).

## Files reviewed

| Workstream | Files |
| --- | --- |
| W1 agent bridge | `server/integrations/voltagent/agents/bridge.ts`, `agents/voltagent-tools.ts` |
| W2 approvals and workflows | `server/integrations/voltagent/workflows/approval-flow.ts`, `approval-step.ts`, `flow-automation-pilot.ts` |
| W9 MCP | `server/integrations/voltagent/mcp/tools.ts` |
| Shared | `server/integrations/voltagent/guard.ts`, `flags.ts`, `server/pre-boot.ts` |

## Findings

| # | Area | Finding | Result |
| --- | --- | --- | --- |
| 1 | Tenancy (W1) | `createAgentBridgeTools` requires a company id, run id and an agent actor before any tool is built. Every call goes through `engine.callTool(companyId, …)`, so the run engine's tenant, budget, risk and approval gates apply. The bridge never holds the registry. | Pass. `agents.test.mjs` |
| 2 | Argument injection (W1) | `parametersToZod` builds a strict schema: unknown keys and unsupported types are refused, so a model cannot pass extra fields to a handler. | Pass. `agents.test.mjs` |
| 3 | Error leakage (W1) | Engine failures reach the model only as fixed codes (`tool_failed`, `tool_timed_out`, `journal_failed`, `bridge_call_failed`). Handler messages are not passed through. Spans carry tool id, role id and outcome only. | Pass. `agents.test.mjs`, `telemetry-w7.test.mjs` |
| 4 | Tenancy (W2) | Step keys are stored as `${companyId}:${key}`; a resume re-checks the step's and the approval's company. | Pass. `workflows.test.mjs` |
| 5 | Approval bypass (W2) | A resume runs only for an approved, unexecuted approval whose `action` equals the step's tool and whose `paramsSha256` equals the stored params' hash. A compare-and-set claim means one resume wins a race. | Pass. `workflows.test.mjs`, `approval-step.test.mjs`, `flow-automation-pilot.test.mjs` |
| 6 | Approval bypass (W2) | `runStep` trusted the caller's `toolId` without checking that the tool it ran had the same name. A mismatched pair would store an approval under the wrong tool id. Resume would still refuse it (finding 5), so this was not exploitable, but it is now refused up front with `step_tool_mismatch`. | Fixed in batch 3. New test in `workflows.test.mjs` |
| 7 | Error leakage (W2) | A throw from `resumeAfterApproval` ends the step as `failed` with the fixed reason `resume_failed`; the thrown text is dropped. | Pass. `workflows.test.mjs` |
| 8 | Approval bypass (W9) | Write tools need an approval id that the injected checker accepts for this tenant, this tool and this exact params hash. No checker means refuse. No write tool is registered. | Pass. `mcp.test.mjs` |
| 9 | Error leakage (W9) | A failed handler returns the fixed message `tool failed`. The `unknown_tool` message echoes the caller's own tool name only. | Pass. `mcp.test.mjs` |
| 10 | Secrets | `assertNoVoltOpsKeys` runs from `server/pre-boot.ts`, the first import of `server/index.ts`, so VoltOps keys can't be used even before other imports load. | Pass. `pre-boot.test.mjs`, `guard.test.mjs` |
| 11 | Guardrails (W10, used by W1) | Guardrails fail closed on a missing tenant, a throw or any non-exact pass. | Pass. `guardrails-fail-closed.test.mjs` |

## Open items that stay with the owner

- W9 tasks 1 to 4 in #383 (which read tools to expose, the internal MCP route, the MCP client dependency, the real approval store for write tools) need product decisions. Until then no write tool is registered and nothing is mounted.
- Gate G5 covers the code as it stands. Mounting any of these modules behind a route is a new change and needs this review repeated for the route.

## How to re-run

```
node --test --experimental-transform-types tests/integrations/voltagent/*.test.mjs
```
