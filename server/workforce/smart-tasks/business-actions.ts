/**
 * Native business action binding for the existing Smart Task ActionPort.
 * Only the overdue and quote reads and their specific internal review effects are bound.
 * No direct registry invocation, arbitrary task creation or customer sends.
 */
import { inspectOverdueServiceInvoices } from '../../modules/business/service-invoice-overdue.mjs';
import { ensureOverdueReviewTask, OVERDUE_REVIEW_TITLE } from '../../modules/business/overdue-review-task.mjs';
import { countOutstandingQuotes } from '../../modules/business/quote-outstanding.mjs';
import { ensureQuoteFollowUpReviewTask, QUOTE_FOLLOW_UP_REVIEW_TITLE } from '../../modules/business/quote-follow-up-review-task.mjs';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import type { ActionPort, ActionRequest } from './runner.ts';

export interface BusinessActionDeps {
  /** Trusted validated current definition, never supplied by action input. */
  minimumOverdueCount?: number;
  /** Trusted validated current quote follow-up definition, never supplied by action input. */
  minimumQuoteCount?: number;
  /** Establish live, authorized tenant transaction, and commit/close it before returning. */
  withAuthorizedRead<T>(request: ActionRequest, read: (db: SqlExecutor) => Promise<T>): Promise<T>;
  /** Supply the trusted actor separately from the task input and commit atomically. */
  withAuthorizedWrite?<T>(request: ActionRequest, write: (db: SqlExecutor, actorId: string) => Promise<T>): Promise<T>;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function isReview(request: ActionRequest, reviewTitle: string): boolean {
  if (typeof request.runKey !== 'string' || !/^[0-9a-f]{64}$/.test(request.runKey) ||
      typeof request.stepId !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(request.stepId) ||
      request.idempotencyKey !== request.runKey + '#' + request.stepId ||
      request.approved !== false || typeof request.companyId !== 'string' || !UUID.test(request.companyId)) return false;
  const input = request.input;
  if (!input || typeof input !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Reflect.ownKeys(input).length !== 2) return false;
  const title = Object.getOwnPropertyDescriptor(input, 'title');
  const count = Object.getOwnPropertyDescriptor(input, 'count');
  return !!title?.enumerable && 'value' in title && title.value === reviewTitle &&
    !!count?.enumerable && 'value' in count && typeof count.value === 'number' &&
    Number.isSafeInteger(count.value) && count.value > 0;
}
export function createBusinessActionPort(deps: BusinessActionDeps): ActionPort {
  return {
    async perform(request) {
      if (request.action === 'staff_tasks.create' && deps.withAuthorizedWrite && request.taskId === 'quote-follow-up') {
        if (!isReview(request, QUOTE_FOLLOW_UP_REVIEW_TITLE)) return { ok: false, error: 'invalid_quote_review_request', retryable: false };
        const { companyId, runKey } = request;
        const output = await deps.withAuthorizedWrite<Readonly<Record<string, unknown>>>(request,
          (db, actorId) => ensureQuoteFollowUpReviewTask(db, companyId, actorId, runKey, deps.minimumQuoteCount));
        return { ok: true, output };
      }
      if (request.action === 'staff_tasks.create' && deps.withAuthorizedWrite) {
        if (!isReview(request, OVERDUE_REVIEW_TITLE)) return { ok: false, error: 'invalid_overdue_review_request', retryable: false };
        const { companyId, runKey } = request;
        const output = await deps.withAuthorizedWrite<Readonly<Record<string, unknown>>>(request,
          (db, actorId) => ensureOverdueReviewTask(db, companyId, actorId, runKey, deps.minimumOverdueCount));
        return { ok: true, output };
      }
      if (request.action === 'quotes.outstanding_summary') {
        // Same fail-closed shape as the overdue summary: no input keys, no identity overrides.
        if (!UUID.test(request.companyId) || request.approved !== false ||
            request.input === null || typeof request.input !== 'object' ||
            ![Object.prototype, null].includes(Object.getPrototypeOf(request.input)) ||
            Reflect.ownKeys(request.input).length !== 0) {
          return { ok: false, error: 'invalid_quote_summary_request', retryable: false };
        }
        const companyId = request.companyId;
        const output = await deps.withAuthorizedRead<Readonly<Record<string, unknown>>>(request, db => countOutstandingQuotes(db, companyId));
        return { ok: true, output };
      }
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
