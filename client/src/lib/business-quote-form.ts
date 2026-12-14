// Client inputs only: the server owns immutable price snapshots and all totals.
export const quotesPath = "/api/desk/business/quotes";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type QuoteStatus = "draft" | "sent" | "approved" | "declined" | "expired";
export type Quote = {
  id: string; companyId: string; clientId: string; propertyId: string | null;
  workOrderId: string | null; status: QuoteStatus; currency: string | null;
  subtotalCents: number; taxCents: number; totalCents: number;
  serviceId: string | null; serviceName: string | null; serviceVersion: number | null;
  durationMinutes: number | null; taxRateBps: number | null;
  sentAt: string | null; expiresAt: string | null; notes: string | null;
};
export type QuoteFields = { clientId: string; propertyId: string; serviceId: string; duration: string; taxPercent: string; notes: string; expiresAt: string };
export const emptyQuote = (): QuoteFields => ({ clientId: "", propertyId: "", serviceId: "", duration: "", taxPercent: "", notes: "", expiresAt: "" });
export function quotePath(id: string, action: "status" | "job") {
  if (!UUID.test(id)) throw new Error("Invalid quote identifier");
  return quotesPath + "/" + id + "/" + action;
}
export function taxBasisPoints(value: string) {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!m) throw new Error("Enter an explicit tax percentage (0–100).");
  const bps = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  if (bps > 10000) throw new Error("Tax percentage cannot exceed 100.");
  return bps;
}
export function quotePayload(f: QuoteFields, creationKey: string, now = Date.now()) {
  if (!UUID.test(f.clientId) || !UUID.test(f.serviceId) || (f.propertyId && !UUID.test(f.propertyId))) throw new Error("Select a customer, service and valid optional property.");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(creationKey) || creationKey.startsWith("booking_")) throw new Error("Invalid quote creation key.");
  const durationMinutes = Number(f.duration);
  if (!/^\d{1,3}$/.test(f.duration) || durationMinutes < 5 || durationMinutes > 480) throw new Error("Duration must be 5–480 whole minutes.");
  if (f.notes.length > 4000) throw new Error("Notes are too long.");
  const expires = f.expiresAt ? new Date(f.expiresAt) : null;
  if (expires && (!Number.isFinite(expires.getTime()) || expires.getTime() <= now)) throw new Error("Expiry must be in the future.");
  return { clientId: f.clientId, propertyId: f.propertyId || null, serviceId: f.serviceId, durationMinutes, taxRateBps: taxBasisPoints(f.taxPercent), creationKey, notes: f.notes.trim() || null, expiresAt: expires?.toISOString() ?? null };
}
export type QuoteRequest = ReturnType<typeof quotePayload>;
export function quoteActions(q: Pick<Quote, "status" | "expiresAt">, now = Date.now()): Exclude<QuoteStatus, "draft">[] {
  const expiry = q.expiresAt === null ? null : Date.parse(q.expiresAt);
  if (expiry !== null && !Number.isFinite(expiry)) return [];
  const expired = expiry !== null && expiry <= now;
  if (q.status === "draft") return expired ? [] : ["sent"];
  if (q.status === "sent") return expired ? ["expired"] : ["approved", "declined"];
  return [];
}
export function jobTitle(value: string) {
  const title = value.trim();
  if (!title || title.length > 200) throw new Error("Enter a job title of 1–200 characters.");
  return title;
}

// Quote totals can exceed the catalogue's per-rate ceiling.
export function quoteMoney(cents: number, currency: string | null) {
  if (!currency || !/^[A-Z]{3}$/.test(currency) || !Number.isSafeInteger(cents) || cents < 0 || cents > 2147483647) return "Amount unavailable";
  return currency + " " + Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");
}
