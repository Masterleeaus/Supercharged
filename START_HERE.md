# START HERE — Supercharged agent operating protocol

One instruction starts a session: **Read START_HERE.md and begin.**

## 1. Establish authority and identity
Read root README, docs/MVP_SCOPE.md, docs/AI_EXECUTION/README.md, issues #615 (roadmap), #636 (coordination), #473 (release gates), and your role guide in docs/AI_EXECUTION/. Identify your provider, account and unique session ID. Do not assume another session's identity or permissions. If account identity is unknown, choose only unclaimed work explicitly within your authorised lane; ask if ownership is ambiguous.

Supercharged is the sole app at titanzero.pro; titanzero.io is the public site. Sorted/Scheduled/Skilled are donors only. Native auth, no Central/Logto. Front Desk is the WordPress plugin. Skilled and other deferred work remain Post-MVP (#637).

## 2. Synchronise before every work slice
Refresh main, open issues, PRs (including drafts), exact branch heads, CI, #636 and target issue comments. Read [the claim protocol](docs/AI_EXECUTION/ROSTER.md) and [the current roster snapshot #654](https://github.com/Masterleeaus/Supercharged/issues/654). The owning issue/PR is the claim record; the snapshot can lag and is not an approval gate. Existing claims and active PRs take precedence over speculative assignments. Never create a duplicate branch for an existing slice. Verify dependencies and shared file ownership, especially schema, migration numbers, journal, runner, lockfiles and API contracts.

## 3. Claim and execute
Self-claim the highest-priority ready MVP slice in your authorized lane. Post the session alias, issue, branch, exact paths, scope, dependencies, UTC start and expiry (three hours), and test plan on the owning issue/PR. Recheck competing claims and branch activity, then start immediately if clear. Do not wait for Zero, a roster update, or an atomic claim service. If a conflict remains, coordinate a handoff or move to a different non-overlapping slice. Use a dedicated branch, never direct main writes. Preserve existing work and donor licence/provenance. Implement coherent tested vertical slices, not just analysis. If blocked, record the blocker and select a different non-overlapping task.

## 4. Verify and integrate
Run relevant tests, builds, fresh/upgrade/rollback migration checks and real two-company negative tests where applicable. Record commands, exact head, results and skipped tests. Never claim unrun checks passed. Open/update a PR linked to its issue. Keep drafts untouched unless their owner explicitly requests promotion. Independent review, required CI, security and dependency gates are mandatory. Do not self-approve or bypass branch protection. Recheck head before merging; merge only with authority and expected head. Update issue checklists only for verified acceptance criteria; close only when all required criteria pass. Preserve deferred work in linked Post-MVP issues.

## 5. Handoff and repeat
Record PR/head, files, test evidence, blockers and next action in the owning issue and #636 when cross-lane coordination is needed. Release completed claims. Active writers can self-renew after rechecking overlap and posting fresh progress and a new three-hour expiry. While CI/review runs, choose another ready non-overlapping slice. Repeat until capacity, permissions or available work is exhausted. Never claim background execution or that other agents have started without evidence.

## Coordinator mode
Prioritise the customer → booking → quote → job → staff assignment → completion → invoice/payment-status journey. Reconcile dependencies, duplicate issues, overlapping claims and migration collisions; maintain accurate checklists and route independent reviews. Do not take over active work without explicit handoff. Use deterministic automation for routine checks where available.

## Commands
Start/Continue: execute the loop. Audit: inspect and fix verified gaps within ownership. Coordinate: reconcile claims/dependencies and handoffs. Report: report verified outcomes and blockers. Explicit user instructions override defaults, not security/release gates. This workflow applies to agents already authorized and running; it does not authorize starting new paid coding sessions.

## Authority and recovery
Product owner decisions recorded in #615 and MVP_SCOPE govern scope; #636 and role guides govern allocation; the roster governs current reservations only. Module DECISIONS.md and historical donor documents cannot override these. Resolve contradictions in the owning issue before changing code. Explicit delegated exceptions must name paths, owner and expiry; they do not transfer permanent ownership. Never infer an account from a branch name.

On restart, recover the existing claim, branch, PR and exact head; inspect unmerged commits and review comments before resuming. If a claim expired, recheck actual writers and post a fresh self-claim before resuming; do not wait for a coordinator if clear. Never reset or force-push another session's work. For a superseded PR, link the replacement and verify coverage before closing; do not close the parent issue prematurely.

## Repository-specific checks
Use Node 22.13+, npm ci, focused tests and scripts/typecheck-area.mjs for changed areas; full typecheck/build and required checks remain CI gates. Read .github/workflows/pr-checks.yml and the other current workflows. CI currently targets main for PR checks: a stacked PR without checks is not green; retarget after its prerequisite merges, inspect the new diff and rerun required checks. Never run migrations against production or use db:push as a shortcut. Check migration SQL pair, journal, runner, schema and real PostgreSQL fresh/upgrade/rollback together. Keep one canonical service catalogue and booking authority. Review Front Desk #477 and retirement #632 alongside the core workflow; optional Assistant #474 cannot block release.
