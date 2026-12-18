# Titan Solution Engineering Workforce — Master Work Plan

## Agent Operating Rule
Use this folder as the canonical handoff location for Titan Solution Engineering Workforce.

1. Read `MASTER-STATUS.json`, this work plan, and `CHANGELOG.md`.
2. Inspect the current master ZIP before making changes.
3. Check the Library for newer relevant deltas, donor builds, recovery packs, and agent outputs.
4. Compare by actual code, contracts, tests, retained features, and fixes — never by filename, date, size, or version alone.
5. Implement only against the newest verified cumulative master.
6. Do not silently remove working functionality.
7. `company_id` is the sole canonical company/tenant boundary. Legacy tenant identifiers are compatibility inputs only.
8. Verify the finished build before promoting it.
9. Create a new cumulative master with the next appropriate version and place it in this folder.
10. Update this file, `MASTER-STATUS.json`, and `CHANGELOG.md`.
11. Keep no more than the newest five verified full master ZIPs in this product folder. Before removing an older master, prove its useful capability is present in retained versions or lineage recovery.

## Work Queue
- [ ] Deep-scan current master for errors, broken references, incomplete integrations, and lost functionality.
- [ ] Re-scan Library for newer relevant work and unique historical capability.
- [ ] Merge useful deltas and donor functionality without regressions.
- [ ] Run syntax, manifest, dependency, security, tenancy, and available regression checks.
- [ ] Record unresolved defects and architectural conflicts.
- [ ] Produce next verified cumulative master version.
- [ ] Update status and changelog with exact completed work and verification evidence.
- [ ] Enforce five-master rolling retention after successful verification.
