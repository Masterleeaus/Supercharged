/**
 * Native business action binding for the existing Smart Task ActionPort.
 * Only the real overdue read is bound here. No direct invocation of workforce
 * registry handlers, no false success for unimplemented actions, no sends.
 */
import { inspectOverdueServiceInvoices } from '../../modules/business/service-invoice-overdue.mjs';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import type { ActionPort, ActionRequest } from './runner.ts';

export interface BusinessActionDeps {
  /** Establish live, authorized tenant transaction, and commit/close it before returning. */
  withAuthorizedRead<T>(request: ActionRequest, read: (db: SqlExecutor) => Promise<T>): Promise<T>;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function createBusinessActionPort(deps: BusinessActionDeps): ActionPort {
  return {
    async perform(request) {
      if (request.action !== 'invoices.overdue_summary') return { ok: false, error: 'action_unbound', retryable: false };
      // The summary takes no filter or identity overrides from task inputs.
      if (!UUID.test(request.companyId) || request.approved !== false ||
          request.input === null || typeof request.input !== 'object' ||
          ![Object.prototype, null].includes(Object.getPrototypeOf(request.input)) ||
          Reflect.ownKeys(request.input).length !== 0) {
        return { ok: false, error: 'invalid_overdue_summary_request', retryable: false };
      }
      // Propagate denial/DB errors: an unavailable read is not an empty invoice set.
      const companyId = request.companyId;
      const output = await deps.withAuthorizedRead<Readonly<Record<string, unknown>>>(request, db => inspectOverdueServiceInvoices(db, companyId));
      return { ok: true, output };
    },
  };
}
