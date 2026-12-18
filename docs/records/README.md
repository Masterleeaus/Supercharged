# Titan Zero engineering records and provenance

Current product direction is maintained in [the README](../../README.md), [workspace architecture](../UNIFIED_WORKSPACE_ARCHITECTURE.md), [MVP scope](../MVP_SCOPE.md) and [roadmap](../ROADMAP.md). Current release evidence belongs to the owning issue/PR and [release gate #473](https://github.com/Masterleeaus/Titan-Zero/issues/473).

The repository also contains preserved engineering evidence. These records do not define current product boundaries or prove today's deployment status:

- `docs/generated/`, `docs/records/`, `docs/working/`, `docs/pending/`: inventories, dated audits, decisions, proposed patches and operational evidence.
- `docs/donors/`, `source/`, `_TITAN_HANDOFF/`, `vendor/`: source provenance, integration records, upstream documents and notices.
- Component `DECISIONS.md`, `VERIFICATION.md`, `PORT-NOTES.md`, test checklists and changelogs: technical context at the recorded revision; verify against the current code.

Keep licence notices, original upstream names, stable API/DB identifiers, exact test and path names and historical facts where needed for reproducibility. Historical branding in those identifiers must not be used for current customer-facing copy or public deployment instructions. When a record conflicts with current architecture, use the canonical documents and verify the implementation. Do not delete evidence or change contracts as part of a prose-only rename.
