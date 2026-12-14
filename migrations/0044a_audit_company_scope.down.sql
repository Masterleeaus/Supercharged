-- Data-preserving rollback of #251/#629 audit scope.
-- Retain company_id, its index, all receipts, RLS, and legacy-writer compatibility:
-- dropping these would lose tenant attribution or break existing global audit logging.
-- Remove only the policies owned by this migration. Do not remove the independent
-- 0031 policy or its grants on databases where it was already applied.
-- Without another applicable policy, RLS denies restricted-role access.
BEGIN;
DROP POLICY IF EXISTS audit_logs_0044a_insert ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_0044a_select ON public.audit_logs;
COMMIT;
