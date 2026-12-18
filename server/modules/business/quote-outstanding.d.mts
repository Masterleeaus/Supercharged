// Type boundary for the canonical read-only outstanding-quote count.
export interface OutstandingQuoteQueryClient {
  query(sql: string, values: readonly unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export const QUOTE_FOLLOW_UP_AGE_DAYS: 3;
export function countOutstandingQuotes(
  client: OutstandingQuoteQueryClient,
  companyId: string,
): Promise<Readonly<{ count: number }>>;
