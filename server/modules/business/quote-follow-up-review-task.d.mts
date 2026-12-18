import type { OutstandingQuoteQueryClient } from './quote-outstanding.mjs';

export const QUOTE_FOLLOW_UP_REVIEW_TITLE: 'Quotes awaiting a customer answer';
export type QuoteFollowUpReviewResult =
  | Readonly<{ status: 'created' | 'existing'; staffTaskId: string; reviewDay: string }>
  | Readonly<{ status: 'no_quotes' | 'below_threshold'; reviewDay: string }>;

export function ensureQuoteFollowUpReviewTask(
  client: OutstandingQuoteQueryClient,
  companyId: string,
  actorId: string,
  runKey: string,
  minimumCount?: number,
): Promise<QuoteFollowUpReviewResult>;
