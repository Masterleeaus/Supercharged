-- Rollback for 0036_tzfd_free_ai_budget.sql. Removes the Free AI ledger, receipts and kill switch.
-- With these tables gone the AI endpoint cannot reserve, so every hosted Free AI request is refused (fail closed).
BEGIN;
DROP TABLE IF EXISTS tzfd_ai_usage_receipts;
DROP TABLE IF EXISTS tzfd_ai_budget_ledger;
DROP TABLE IF EXISTS tzfd_ai_controls;
COMMIT;
