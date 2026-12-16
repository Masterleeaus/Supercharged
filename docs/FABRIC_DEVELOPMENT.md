# Fabric for development agents

This is offline development tooling for GitHub agents, not a deployed plugin installer or an activation boundary. It works on a checkout with Node 22.13+ and does not require an application server, database, AI provider, or npm installation for the focused checks.

## Use on every relevant donor-package task

1. Resume the existing package issue and reconcile donor source, current main, existing integration code and active claims. Use the canonical development registry, not a second catalogue.
2. Run the existing Fabric registry CLI before selecting or changing a capability. Read its blockers and impact report; a missing inventory means unknown impact, not zero dependencies.
3. Obtain an owner-reviewed source passport, exact artifact bytes and canonical capability dependency snapshot from the existing importer and package owners. Use the preparation CLI to check these inputs. Do not invent metadata to make a candidate pass.
4. Reuse original modules and tests, connect them through canonical Supercharged services, and test real callers. The candidate result is not installation or approval evidence.
5. Run the focused Fabric suite before opening a relevant PR. Record exact head, source identity, commands/results, remaining blockers and real workflow evidence. Hand off for independent review and keep the existing full PR gates.

## Commands available on current main

Run from the repository root:

```sh
node --test --experimental-transform-types tests/integration-fabric/*.test.*
node --experimental-transform-types scripts/fabric-prepare.mjs registry docs/donors/CAPABILITY_REGISTRY.json intelligence.intent.recognition
node --experimental-transform-types scripts/fabric-prepare.mjs prepare candidate.json source.zip
```

The last command needs your local candidate JSON with passport, capabilityRequirements and canonicalSnapshot, plus the exact donor artifact. Use local approved source files; do not commit archives, private storage locators or credentials.

Exit codes: 0 = offline candidate; 1 = blocked; 2 = invalid input. All outputs are non-authorizing. The expanded package/language/parity/bundle/substitute CLI is tracked separately in PR #951; use those modes only after it merges and check the actual CLI version on your checkout.

## GitHub feedback

The Fabric development feedback workflow runs on relevant PR path changes or manual dispatch (after the workflow is on the default branch). It runs the focused suite without npm ci, then adds aggregate canonical registry metadata-gap counts to the Actions job summary. Missing metadata remains visible without blocking unrelated development. Invalid registry shape or test failures fail the focused job. It is not a replacement for full PR checks, security, review, tenant isolation, real package tests or deployment gates. Do not publish private archive contents or raw parity observations in PR logs.

## Next integration steps

Importer #857 owns archive inspection and the normalized inventory; Fabric consumes it. Shared gateway contract #853, canonical registration #854 and receipts/lifecycle #858 remain separate authorities. No automatic untrusted code execution, dependency installation or activation. Prioritize actual repeatable package delivery, not additional disconnected helper functions. Track remaining work on #864 and the owning product package issue.
