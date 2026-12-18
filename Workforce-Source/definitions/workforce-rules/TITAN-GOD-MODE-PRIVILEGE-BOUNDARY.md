# Titan God Mode — Privilege Boundary Contract

## Purpose
This contract exists to stop future implementations from reducing Titan God Mode to a conventional `super_admin` boolean.

## Required implementation properties

- Use a distinct authority class/claim for Titan God Mode.
- Never infer Titan God Mode from ordinary role hierarchy.
- Never persist Titan God Mode as a tenant/company membership.
- Never expose a normal admin UI control that can assign it.
- Never let role cloning duplicate it.
- Never let company import/export recreate it.
- Never let backup restore into another actor silently create it.
- Never let API clients request it through mutable role payloads.
- Never let AI tools modify its binding.
- Never let service accounts inherit it.
- Never let support impersonation assume it.

## Recommended enforcement layers

1. Authentication identity binding.
2. Server-side authorization invariant.
3. Database integrity/invariant.
4. API input rejection.
5. Admin UI omission.
6. Audit event for every Titan God Mode action.
7. Cross-company target scope requirement.
8. High-risk action confirmation/policy.
9. Separate secret/key lifecycle from tenant credentials.
10. Regression tests for escalation attempts.

## Required negative tests

Reject attempts to obtain Titan God Mode by:
- client owner promotion;
- platform admin promotion;
- direct tenant role edit;
- API role mutation;
- imported company configuration;
- workforce role activation;
- AI tool execution;
- service-account creation;
- impersonation;
- copied session;
- role alias manipulation;
- legacy `super_admin` mapping;
- tenant ID spoofing;
- permission wildcard;
- database seed intended for normal tenants.

## Compatibility
Legacy labels such as `system_owner`, `root_admin`, `platform_owner`, `master_admin` or similar may map to Titan God Mode only in an explicit migration adapter with deterministic identity validation. They must not remain parallel authorities.
