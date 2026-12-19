# Field invoice workflow source recovery

Issues #1115, #1113, #927 and #481. Pinned source Masterleeaus/Titan-Zero-Field-Service-Workforce@e74cfa4523de1fc33fa7c7b867cc90accecc2923. All 51 originals (20 implementation files and 31 historical test fixtures) verified by Git blob identity. Historical tests retain their original dependencies and are not host test passes.

Do not activate legacy account-scoped database writers, public token access that bypasses RLS, deletion of financial records, direct provider integrations, deposit credits or alternate payment state synchronisation. Canonical PostgreSQL transactions, receipt evidence, current tenant authorization, exact integer money, approval and ledger-trigger invariants remain authoritative. Preserve AU scope and no outbound funds without exact owner approval.

Native adaptation: use one bounded amount, currency and record-identity validation for both approval preview and actual invoice creation, after the existing completed-job checks and before any insert. Preserve the existing-invoice replay path. Source principles: donor invoice totals/payment validation and closeout evidence; native invoice lifecycle and quote totals contracts are stronger and retained. Native regressions cover malformed, inconsistent and out-of-range amounts, currency and mismatched quote identity. No new ledger or payments provider.

Exact-head CI, independent review, licensing/Fabric, native mounted acceptance and original fixture adaptation outstanding. Shared base CI failures are separately claimed.
