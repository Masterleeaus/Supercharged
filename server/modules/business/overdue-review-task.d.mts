import type { OverdueInvoiceQueryClient } from './service-invoice-overdue.mjs';

export const OVERDUE_REVIEW_TITLE: 'Overdue invoices to review';
export type OverdueReviewResult =
  | Readonly<{ status: 'created' | 'existing'; staffTaskId: string; reviewDay: string }>
  | Readonly<{ status: 'no_overdue' | 'below_threshold'; reviewDay: string }>;

export function ensureOverdueReviewTask(
  client: OverdueInvoiceQueryClient,
  companyId: string,
  actorId: string,
  runKey: string,
  minimumCount?: number,
): Promise<OverdueReviewResult>;
