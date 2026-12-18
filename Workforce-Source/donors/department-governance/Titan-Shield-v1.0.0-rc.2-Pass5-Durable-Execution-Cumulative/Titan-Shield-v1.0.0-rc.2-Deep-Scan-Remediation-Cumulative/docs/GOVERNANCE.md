# Governance

Shield contributes quality/safety governance constraints to Titan Autonomy using `governance-authority-constraint` v1.0. `PASS` adds no restriction; `CONTRACT` supplies an upper bound; `REQUIRE_APPROVAL`, `HOLD` and `DENY` restrict execution. Shield never sets desired or earned authority. Fresh Risk/Assurance/Shield constraints must be re-evaluated before consequential Command Bus execution.

A passing reinspection changes only Shield's own finding lifecycle. INFO/LOW/MEDIUM may be closed when exact-definition deterministic closure criteria are satisfied. HIGH/CRITICAL remain `HELD` until independent Assurance clearance is available through a stable public contract. Neither human override nor Shield's own reinspection result can substitute for that independent gate.
