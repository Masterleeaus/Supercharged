// Navigation hints only. Destination APIs must independently authorize the record.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const destinations = { customer: "/app/customers", quote: "/app/quotes", job: "/app/jobs", invoice: "/app/invoices" } as const;
export type BusinessRecordKind = keyof typeof destinations;
export function recordHref(kind: BusinessRecordKind, id: string, companyId: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(destinations, kind) || !UUID.test(id) || !UUID.test(companyId)) return null;
  return destinations[kind] + "?" + new URLSearchParams({ record: id.toLowerCase(), workspace: companyId.toLowerCase() });
}
export function linkedRecord(search: string, companyId: string): string | null {
  if (!UUID.test(companyId)) return null;
  const params = new URLSearchParams(search);
  const records = params.getAll("record"), workspaces = params.getAll("workspace");
  if (records.length !== 1 || workspaces.length !== 1 || !UUID.test(records[0]) || workspaces[0].toLowerCase() !== companyId.toLowerCase()) return null;
  return records[0].toLowerCase();
}

// Preselect a quote only; the invoice workspace still checks completed work and requires submission.
export function invoiceQuoteHref(id: string, companyId: string): string | null {
  if (!UUID.test(id) || !UUID.test(companyId)) return null;
  return "/app/invoices?" + new URLSearchParams({ quote: id.toLowerCase(), workspace: companyId.toLowerCase() });
}
export function linkedInvoiceQuote(search: string, companyId: string): string {
  const params = new URLSearchParams(search);
  const quotes = params.getAll("quote"), workspaces = params.getAll("workspace");
  return UUID.test(companyId) && quotes.length === 1 && workspaces.length === 1 && UUID.test(quotes[0]) && workspaces[0].toLowerCase() === companyId.toLowerCase() && !params.has("record") ? quotes[0].toLowerCase() : "";
}

// Booking IDs are case-sensitive canonical references, not necessarily UUIDs.
const BOOKING_ID = /^[A-Za-z0-9-]{1,64}$/;
export function bookingQuotesHref(id: string, companyId: string): string | null {
  if (!BOOKING_ID.test(id) || !UUID.test(companyId)) return null;
  return "/app/quotes?" + new URLSearchParams({ booking: id, workspace: companyId.toLowerCase() });
}
export function linkedBookingQuote(search: string, companyId: string): string | null {
  const params = new URLSearchParams(search);
  const bookings = params.getAll("booking"), workspaces = params.getAll("workspace");
  return UUID.test(companyId) && bookings.length === 1 && BOOKING_ID.test(bookings[0]) &&
    workspaces.length === 1 && workspaces[0].toLowerCase() === companyId.toLowerCase() &&
    !params.has("record") && !params.has("quote") ? bookings[0] : null;
}
export function quotesForBooking<T extends { companyId: string; bookingId?: string | null }>(rows: readonly T[], companyId: string, bookingId: string | null): T[] {
  return rows.filter(row => row.companyId === companyId && (bookingId === null || row.bookingId === bookingId));
}
