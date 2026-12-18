/**
 * The fixed shape shared by the daily internal review Smart Tasks (#613):
 * read one canonical count, stop below a minimum, raise one staff task.
 * Each spec names its canonical template, read step, schedule time, operator
 * rollout switch and its job on the existing workforce scheduler. Specs are
 * server constants; nothing here comes from task input, a client or a model.
 */
export interface ReviewTaskSpec {
  readonly taskId: 'overdue-invoice-check' | 'quote-follow-up';
  /** Prefix for runner and schedule error codes, kept stable for overdue. */
  readonly prefix: 'overdue' | 'quote';
  readonly readStepId: string;
  readonly readAction: 'invoices.overdue_summary' | 'quotes.outstanding_summary';
  /** Local business time of the daily run, matching the template trigger. */
  readonly at: string;
  readonly sweepJobId: string;
  readonly rolloutEnv: { readonly enabled: string; readonly companies: string };
  /** Business action port minimum for this task's effect. */
  portMinimum(minimumCount: number): { minimumOverdueCount?: number; minimumQuoteCount?: number };
}

export const OVERDUE_REVIEW_SPEC: ReviewTaskSpec = Object.freeze({
  taskId: 'overdue-invoice-check',
  prefix: 'overdue',
  readStepId: 'overdue',
  readAction: 'invoices.overdue_summary',
  at: '09:00',
  sweepJobId: 'smart-task-overdue-sweep',
  rolloutEnv: Object.freeze({ enabled: 'SMART_TASK_OVERDUE_ENABLED', companies: 'SMART_TASK_OVERDUE_COMPANY_IDS' }),
  portMinimum: (minimumCount: number) => ({ minimumOverdueCount: minimumCount }),
});

export const QUOTE_REVIEW_SPEC: ReviewTaskSpec = Object.freeze({
  taskId: 'quote-follow-up',
  prefix: 'quote',
  readStepId: 'outstanding',
  readAction: 'quotes.outstanding_summary',
  at: '09:30',
  sweepJobId: 'smart-task-quote-sweep',
  rolloutEnv: Object.freeze({ enabled: 'SMART_TASK_QUOTE_ENABLED', companies: 'SMART_TASK_QUOTE_COMPANY_IDS' }),
  portMinimum: (minimumCount: number) => ({ minimumQuoteCount: minimumCount }),
});
