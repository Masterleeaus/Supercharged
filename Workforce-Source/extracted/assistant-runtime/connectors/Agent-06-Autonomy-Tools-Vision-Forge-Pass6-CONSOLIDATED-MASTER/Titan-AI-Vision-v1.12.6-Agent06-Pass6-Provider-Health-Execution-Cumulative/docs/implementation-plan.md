# Titan AI Vision Implementation Plan

Goal: convert the prior Titan Vision v1–v3 delta work into a standalone blueprint-compliant extension.

1. Package/lifecycle: native provider, route isolation, config, menu registration, idempotent migrations.
2. Vision domain: mode/profile registries, evidence checklist, prompt policy, structured parser.
3. Provider gateway: host binding adapters plus OpenAI Responses API fallback.
4. Evidence: immutable source records, SHA-256 fingerprints, annotations, human review.
5. Workflows: governed routing into Titan Assist/Autonomy/Assurance.
6. UI: user capture/analyse surface, evidence review, admin diagnostics.
7. Verification: manifest schema, PHP syntax, static security contracts, ZIP integrity.
