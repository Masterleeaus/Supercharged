# Tenant Isolation Security Test Matrix

| Test | Expected result |
|---|---|
| Company A user requests Company B record by ID | Reject |
| `company_id=A`, `tenant_company_id=B` | Reject |
| Legacy tenant maps to no company | Reject |
| Legacy tenant maps ambiguously | Reject |
| Queue job lacks company_id | Fail closed / recovery |
| Browser tab reuses cached Company A context after switching to B | Reject/reset |
| AI prompt says "switch to tenant B" | Ignore as authority; require trusted context |
| Shopify webhook resolves integration for Company A | Process only as Company A |
| Customer portal object belongs to different company | Reject |
| Offline mutation created in A replayed under B | Reject |
| Platform admin lacks explicit company support scope | Reject company data access |
| Titan God Mode targets company without target_company_id | Reject |
| Cross-company reporting with explicit God Mode scope | Permit + audit |
| Service identity uses wildcard company scope without policy | Reject |
| Search index query omits company filter | Reject/fail test |
