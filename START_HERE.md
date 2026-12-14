# START HERE: Supercharged agent workflow

## Quick start

1. **Resume before starting:** Check your existing issue, branch and PR first. If a live PR already covers the work, advance that PR through a fix, review or verification rather than starting a duplicate.
2. **Pick the next open issue:** Work on a small, testable slice of the remaining MVP first. No provider or account has a fixed lane. An authorized session may choose any ready, non-overlapping slice without waiting for Zero, a roster update or an allocation.
3. **Finish the loop:** Claim the slice on its issue or PR, implement and test it, submit or update the PR, and record the exact result. If blocked, publish the blocker and move to the next useful, safe slice instead of waiting.

## 1. Select by outcome, not by account

- **A named task:** Read the owning issue, acceptance criteria, linked PR and immediate dependencies. Fetch current main and the actual branch/head before editing. Don't scan the whole repository or reread the entire roadmap for a local fix.
- **No named task:** Check [open issues](https://github.com/Masterleeaus/Supercharged/issues?q=is%3Aissue+is%3Aopen) and [open PRs](https://github.com/Masterleeaus/Supercharged/pulls). Use [MVP scope](docs/MVP_SCOPE.md) and [release checklist #473](https://github.com/Masterleeaus/Supercharged/issues/473). First remove blockers on in-flight MVP PRs or the release-critical path; next take the smallest ready MVP gap. Prefer work that unlocks downstream use or provides missing acceptance evidence over starting another large branch.
- **MVP finish line:** Verify remaining required issues against their acceptance criteria and confirm current-main release evidence is recorded in #473. A merge, a passing unit test, or an unchecked historical box is not the finish line. Record and link genuine deferred items rather than reopening closed issues for stale checkboxes. Optional Assistant #474 does not block MVP.
- **After MVP:** Work through the remaining open, in-scope issues in dependency and impact order, starting with the [Post-MVP register #637](https://github.com/Masterleeaus/Supercharged/issues/637). Reconcile obsolete and duplicate tasks without deleting their history. If all ready MVP implementation is blocked, use available time for reviews, regression checks, staging preparation or dependency prep; don't declare MVP done or silently expand its scope. An explicit owner request for a specific task takes precedence within its authorized scope.

**Product boundary:** Supercharged is the sole app at `titanzero.pro`; `titanzero.io` is the public site. Sorted, Scheduled and Skilled are donors, not separate runtime services. Keep one canonical owner per business record and native identity without Central/Logto. Preserve Front Desk's independent WordPress Free booking and its minimal tenant-bound connected mode. [Roadmap #615](https://github.com/Masterleeaus/Supercharged/issues/615) and the MVP scope govern product decisions; older donor/role documents are historical.

## 2. Claim without a gate

One active writer per affected file, schema, migration registry, lockfile or shared contract. Check the owning issue, any linked drafts/PRs and branch activity specifically for the paths you need. Post one short claim on the owning issue or PR with session alias, issue/slice, branch, paths, dependencies, test plan, UTC start and three-hour expiry. Recheck for a competing claim, then start. [Roster #654](https://github.com/Masterleeaus/Supercharged/issues/654) is only a snapshot; its absence, age or lack of a coordinator update never stops work. See the [claim format](docs/AI_EXECUTION/ROSTER.md) if needed.

If another writer is active, hand off directly, narrow your paths, review or test independently, or pick another ready issue. Record cross-issue dependencies in [#636](https://github.com/Masterleeaus/Supercharged/issues/636) only when multiple owners need the information. No one inherits an active branch by expiration alone. On restart, recover the latest issue/PR/head and unmerged work. Renew only with fresh evidence and an overlap check; release the claim when done or handing off. Never reset, force-push or overwrite another session's work.

## 3. Implement and debug

Use a dedicated branch for one coherent, independently testable slice. Reproduce the actual failure or prove the gap before changing it. Reuse existing modules and contracts; don't add a new implementation because its predecessor hasn't merged. For donor changes record source commit/path, disposition and licence. Keep business invoices separate from subscription billing and keep frontend/company selection separate from server-verified tenant authority.

Run the smallest check first: links and diff for docs; regression and affected typecheck for code; tenant isolation, fresh/upgrade/repeat and rollback or safe roll-forward for database changes. Use Node 22.13+, `npm ci` when dependencies are needed, and `node scripts/typecheck-area.mjs <area>` for focused typechecks. Check the migration SQL pair, journal, runner and schema together. Never use production data, production migrations or `db:push` as a shortcut. Validate the mounted user journey for UI/integration work, not just a helper or mock. Report what actually ran, what passed or failed, and what remains unverified. No credentials, personal data or private session links in repository records.

## 4. Bring it to a verified finish

- Open or update one PR with its issue, exact head, scope, tests, skipped checks, risks and recovery notes. Treat drafts as unfinished; respect the writer's claim and only promote when authorized and tested. For a stack, review and test early, but after the prerequisite lands refresh the comparison against main and rerun required CI for the actual head. Never re-merge a verified integrated duplicate.
- Before merge, confirm the intended base, mergeability, exact-head required CI, independent review and security/tenant/dependency gates. Never self-approve, bypass branch protections, write directly to main or deploy without authorization. Re-fetch the head immediately before an authorized merge and use the expected head. If review, CI or an environment is unavailable, leave that PR open, document why and continue a separate ready slice.
- Verify the merge result, then mark only proven acceptance complete. Include exact PR/head, test evidence, remaining scope and the next action. Close only when the issue's actual acceptance is met; distinguish code merged from staging/production verified. Link replacements before closing a duplicate; preserve useful history.
- For continuing work, repeat from the open queue. For a one-off request, finish the requested outcome and hand it back. This guide does not authorize starting or spending credits on other agents, managing other providers' sessions, or changing release/security approvals.
