## Authoritative product boundary — 14 December 2026

- **Only customer-facing business application:** Supercharged. Do not create or market separate Sorted, Scheduled, Skilled, Synced, Solo, Central, Agent Team or Smart Tasks applications, logins, subscriptions or deployment targets.
- **Public website:** https://titanzero.io for marketing, product information, documentation, pricing and support.
- **Application entry point:** https://titanzero.pro for Supercharged registration, login, account recovery and the authenticated workspace.
- **Donor repositories:** Sorted, Scheduled and Skilled are source/history only. Migrate only required capabilities into Supercharged modules; do not retain their app shells or competing data authorities.
- **Front Desk:** the single WordPress plugin and distribution channel. Free local booking remains independent; optional connected mode uses the secure, tenant-bound Supercharged contract.
- **Identity:** Supercharged owns native authentication, companies, memberships, roles, permissions, entitlements and audit. Central/Logto are not target dependencies.

This boundary is governed by the root [README](https://github.com/Masterleeaus/Supercharged/blob/main/README.md), [master roadmap #615](https://github.com/Masterleeaus/Supercharged/issues/615) and [MVP scope](https://github.com/Masterleeaus/Supercharged/blob/main/docs/MVP_SCOPE.md). If older text conflicts, treat it as historical and do not implement it.

---

# Working rules for this project

These rules apply to every session in this repository. Jason has asked for them to be followed every time.

## Live ownership roster

Read the [live agent roster #654](https://github.com/Masterleeaus/Supercharged/issues/654) and the owning issue/PR before claiming or editing work. Only a verified Running allocation before its listed Melbourne expiry reserves the named scope. Queued work does not reserve files. Check for an existing writer even after expiry or when a lane has no active row. Never overlap active claims on shared files, schemas, migrations, runner, journal, or contracts.

The roster is a read-only coordination reference for Claude. Existing Claude claims remain on the owning issues and PRs. See the [shared roster rules](docs/AI_EXECUTION/README.md#live-ownership-roster) and the account-specific guides before working in a shared lane.

## Questions

- Ask one question at a time. Never send a batch of questions in one message.
- Wait for the answer before asking the next question.
- When the answer is a choice between options, use the AskUserQuestion tool with the options, not a numbered list in prose.
- Ask only when the decision changes what gets built. For anything with a sensible default, decide, carry on, and list the decision in the final summary so Jason can review it.

## Decisions

- Record every decision that changes behaviour in /home/claude/supercharged-fixes-checklist.md (or the matching checklist) with the date.
- Do not run a full `tsc` on this 8 GB machine; it runs out of memory. Use narrow checks.

## Output

- Keep replies short and structured: a result line, then the list of changes, then any open question.
- Use plain words. Jason has vision limits and works mainly on an iPad, so avoid dense tables and small print.
