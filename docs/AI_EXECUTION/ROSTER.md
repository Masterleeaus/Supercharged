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
