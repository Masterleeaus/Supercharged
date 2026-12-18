# Titan Zero Assurance Kernel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a framework-light, company-safe assurance kernel and wire QualityControl tenancy to explicit Titan Zero execution context.

**Architecture:** Immutable value objects carry company/actor/governance metadata; small services hold context, evaluate authority and register capabilities. Laravel integration is isolated to one module provider and the existing QualityControl scoping trait.

**Tech Stack:** PHP 8.1+ compatible syntax, Laravel service provider bridge, plain PHP verification harness.

**Spec:** `docs/superpowers/specs/2026-08-22-titan-zero-assurance-kernel-design.md`

## Global Constraints

- `company_id` is the only canonical tenant/company key.
- No user-ID-to-company fallback.
- Autonomous execution must not require `Auth`.
- Missing company context fails closed for QualityControl company-scoped reads and fails explicitly for writes.
- Existing donor parse failures are baseline debt and must not be counted as Pass 1 success.

---

### Task 1: Core context and identifiers

**Files:** Create `TitanZeroAssurance/ValueObjects/CompanyExecutionContext.php`, `TitanZeroAssurance/Services/ExecutionContextStore.php`, `TitanZeroAssurance/Support/Identifier.php`; test in `TitanZeroAssurance/Tests/run.php`.

**Interfaces:** Context exposes company, actor, correlation, causation and idempotency identifiers; store exposes `current`, `require`, `set`, `clear`, `runWith`.

- [ ] Write failing tests for validation, missing context and nested context restoration.
- [ ] Run tests and verify failure is due to missing classes.
- [ ] Implement minimal classes.
- [ ] Run tests and verify pass.

### Task 2: Assurance envelopes

**Files:** Create `SignalEnvelope.php`, `EvidenceRef.php`, `AssuranceFinding.php`, `WorkItemRequest.php`, `AuditEvent.php` under `TitanZeroAssurance/ValueObjects`.

**Interfaces:** Every envelope has explicit `company_id`; cross-company references reject mismatches; `toArray()` returns transport-safe data.

- [ ] Add failing behavioral tests.
- [ ] Implement minimal immutable value objects.
- [ ] Run tests and verify pass.

### Task 3: Authority and capabilities

**Files:** Create `AuthorityDecision.php`, `CapabilityDefinition.php`, `AuthorityPolicy.php`, `CapabilityRegistry.php`.

**Interfaces:** Risk gate returns `allowed`, `approval_required`, or `blocked`; registry rejects conflicting duplicate keys.

- [ ] Add failing authority/capability tests.
- [ ] Implement minimal policy and registry.
- [ ] Run tests and verify pass.

### Task 4: Laravel module registration

**Files:** Create `module.json`, `composer.json`, provider/config/manifests/README for `TitanZeroAssurance`.

**Interfaces:** Service provider binds singleton context store, policy and registry and registers kernel capabilities.

- [ ] Add static module-shape assertions.
- [ ] Add module metadata/provider implementation.
- [ ] Lint all new PHP.

### Task 5: QualityControl execution-context bridge

**Files:** Modify `QualityControl/Traits/CompanyScoped.php`; modify `QualityControl/Providers/QualityControlServiceProvider.php`.

**Interfaces:** QualityControl resolves explicit Titan Zero context before web Auth fallback; absent company context on a company-scoped read yields no rows; missing context on write throws.

- [ ] Add failing source-invariant assertions.
- [ ] Implement bridge and fail-closed scope.
- [ ] Lint modified PHP and run kernel tests.

### Task 6: Fresh verification and package

**Files:** Create `TitanZeroAssurance/VERIFY_PASS1.php`, `TitanZeroAssurance/PASS1_VERIFICATION.md`, root `TITAN_ZERO_ASSURANCE_ROADMAP.md`.

- [ ] Run standalone verifier.
- [ ] Re-run full-package PHP lint and prove no new failures beyond the recorded 29-file legacy baseline.
- [ ] Parse all JSON.
- [ ] Produce a cumulative ZIP and SHA-256.
