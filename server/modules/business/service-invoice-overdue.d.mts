// Type boundary for the canonical read-only overdue service-invoice aggregate.
export interface OverdueInvoiceCurrencySummary {
  readonly currency: string;
  readonly count: number;
  readonly outstandingCents: number;
}
export interface OverdueInvoiceQueryClient {
  query(sql: string, values: readonly unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export function inspectOverdueServiceInvoices(
  client: OverdueInvoiceQueryClient,
  companyId: string,
): Promise<Readonly<{
  count: number;
  byCurrency: readonly OverdueInvoiceCurrencySummary[];
}>>;
