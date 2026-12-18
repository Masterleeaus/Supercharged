// Type boundary for the canonical read-only outstanding-quote count.
export interface OutstandingQuoteQueryClient {
  query(sql: string, values: readonly unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export function countOutstandingQuotes(
  client: OutstandingQuoteQueryClient,
  companyId: string,
): Promise<Readonly<{ count: number }>>;
