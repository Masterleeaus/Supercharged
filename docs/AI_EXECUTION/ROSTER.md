# Live roster protocol

The owning issue or PR is the live claim record. [Roster #654](https://github.com/Masterleeaus/Supercharged/issues/654) is the current snapshot, #636 is for cross-lane decisions, and the execution guide defines standing lanes. **Self-claim ready work in your existing authorized lane; do not wait for a coordinator, roster edit, or automated claim tool.**

## Claim format
Post one claim on the owning issue or PR; don't duplicate it across channels. Use #636 only if cross-lane coordination is needed:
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
Before editing, refresh the owning issue, roster and branch activity. Start immediately if your scope is clear. Comments are not atomic locks. If files are contested, coordinate directly with the other writer, narrow your scope, or claim another ready non-overlapping task. Do not idle waiting for Zero. Expiry alone never authorizes touching someone else's active work.

Post progress, PR/head and evidence on the owning issue/PR. If still active, self-renew only after rechecking ownership and posting a new three-hour expiry. On completion or handoff, mark released and remove it from any active roster view, retaining issue history. Expired entries are excluded from the active view but branch activity must be checked before reassignment. Do not delete historical evidence. No agent may reserve another agent's identity.

## Optional tooling follow-up (not a work prerequisite)
Implement an atomic claim store with compare-and-swap, expiry/renew/release, conflict checks for paths and issue slices, and a generated active roster. Add scheduled expiry reconciliation and PR/CI event checks. Until implemented, do not claim these are automatic.

## Atomic reservation design (not yet deployed)
Use a dedicated coordination branch separate from main and application PRs. Store a single JSON roster with unique claim IDs, session IDs, issue/slice keys, normalized repository-relative paths (directory reservations cover descendants), UTC timestamps and revision history. Read branch head, validate all claims and overlaps, create a commit with that exact head as sole parent, then advance the ref without force. A concurrent sibling commit must be rejected; reload and revalidate, never blindly retry. Claim, renew and release all use this protocol. Do not delete an expired reservation while an unresolved active PR or writer is still using its paths; quarantine for coordinator review. Expiry removes it from the active view, not the historical record. Require explicit handoff before another session edits those paths. Use a single roster authority, not independent copies on feature branches. Until the branch and client are deployed and tested, self-claims on owning issues/PRs are the supported workflow, not a degraded mode requiring approval.

## Handoff fields
Record last heartbeat, exact PR head, test commands/results/skips, remaining acceptance criteria, blocking PRs, and next owner or unassigned status. Never put credentials or customer data in roster entries.

## Implementation status
The optional coordination/roster branch and docs/AI_EXECUTION/ROSTER.json are experimental. Their bootstrap state applies only to the optional client; it never blocks issue/PR self-claims. scripts/agent-roster.mjs provides pure claim/renew/release transitions and active view; run node --test tests/coordination/agent-roster.test.mjs. The caller must enforce session identity, load the exact roster branch head, commit the resulting JSON and advance the ref with expected SHA and no force. The experimental JSON store has no production client or cleanup enabled. This is separate from scheduled cleanup of the GitHub roster snapshot #654. Do not edit the JSON directly to bypass validation.
