# Live roster protocol

The live claim record currently resides in GitHub issue #636 and the owning issue comments. This document is the protocol, not a fabricated list of active agents. The existing ownership register in README.md defines default lanes, not live session status.

## Claim format
Post a claim in #636 and link it from the owning issue:
```yaml
session: provider-account-unique-session
issue: 629
branch: agent/example/slice
paths: [exact/path]
scope: one coherent slice
dependencies: [PR or issue]
started_utc: ISO-8601
expires_utc: ISO-8601 (start + 3 hours)
status: claimed
pr: null
head: null
tests: planned commands
```
Before editing, refresh claims and branch activity. If competing claims exist, stop and coordinate. Comments are not atomic locks: until a compare-and-swap roster service is deployed, use explicit coordinator confirmation for contested/shared paths. Never treat expiry alone as permission to overwrite ongoing work.

Update the claim with heartbeat, PR/head and evidence; renew before expiry if still active. On completion or handoff, mark released and remove it from any active roster view, retaining issue history. Expired entries are excluded from the active view but branch activity must be checked before reassignment. Do not delete historical evidence. No agent may reserve another agent's identity.

## Automation follow-up
Implement an atomic claim store with compare-and-swap, expiry/renew/release, conflict checks for paths and issue slices, and a generated active roster. Add scheduled expiry reconciliation and PR/CI event checks. Until implemented, do not claim these are automatic.

## Atomic reservation design (not yet deployed)
Use a dedicated coordination branch separate from main and application PRs. Store a single JSON roster with unique claim IDs, session IDs, issue/slice keys, normalized repository-relative paths (directory reservations cover descendants), UTC timestamps and revision history. Read branch head, validate all claims and overlaps, create a commit with that exact head as sole parent, then advance the ref without force. A concurrent sibling commit must be rejected; reload and revalidate, never blindly retry. Claim, renew and release all use this protocol. Do not delete an expired reservation while an unresolved active PR or writer is still using its paths; quarantine for coordinator review. Expiry removes it from the active view, not the historical record. Require explicit handoff before another session edits those paths. Use a single roster authority, not independent copies on feature branches. Until the branch and client are deployed and tested, issue claims plus coordinator confirmation remain the fallback.

## Handoff fields
Record last heartbeat, exact PR head, test commands/results/skips, remaining acceptance criteria, blocking PRs, and next owner or unassigned status. Never put credentials or customer data in roster entries.

## Implementation status
The coordination/roster branch and docs/AI_EXECUTION/ROSTER.json exist. bootstrapPending is true until the coordinator reconciles live issue claims and PRs. scripts/agent-roster.mjs provides pure claim/renew/release transitions and active view; run node --test tests/coordination/agent-roster.test.mjs. The caller must enforce session identity, load the exact roster branch head, commit the resulting JSON and advance the ref with expected SHA and no force. No production client or scheduled cleanup is enabled yet. Do not edit the JSON directly to bypass validation.
