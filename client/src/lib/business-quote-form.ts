// Client inputs only: the server owns immutable price snapshots and all totals.
export const quotesPath = "/api/desk/business/quotes";
export const multilineQuotesPath = quotesPath + "/multiline";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type QuoteStatus = "draft" | "sent" | "approved" | "declined" | "expired";
export type Quote = {
  id: string; companyId: string; clientId: string; propertyId: string | null;
  workOrderId: string | null; status: QuoteStatus; currency: string | null;
  subtotalCents: number; taxCents: number; totalCents: number;
  serviceId: string | null; serviceName: string | null; serviceVersion: number | null;
  durationMinutes: number | null; taxRateBps: number | null;
  multilineSnapshot?: { version: 1; discountBps: number; lines: Array<{id:string;serviceName:string;quantity:number;durationMinutes:number;grossMinor:number;lineDiscountMinor:number;quoteDiscountMinor:number;subtotalMinor:number;taxMinor:number;totalMinor:number}> } | null;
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
export type QuoteLineFields = {id:string;serviceId:string;duration:string;quantity:string;discountPercent:string;taxPercent:string};
export function multilineQuotePayload(f:QuoteFields, lines:QuoteLineFields[], discountPercent:string, creationKey:string, now=Date.now()){
  if(lines.length<1||lines.length>200||new Set(lines.map(l=>l.id.toLowerCase())).size!==lines.length)throw new Error("Enter 1–200 distinct quote lines.");
  const normalized=lines.map(l=>{
    if(!UUID.test(l.id)||!UUID.test(l.serviceId)||!/^\d{1,3}$/.test(l.duration)||Number(l.duration)<5||Number(l.duration)>480||!/^\d{1,7}$/.test(l.quantity)||Number(l.quantity)<1||Number(l.quantity)>1000000)throw new Error("Each line requires a service, 5–480 minutes and a positive whole quantity.");
    return {id:l.id,serviceId:l.serviceId,durationMinutes:Number(l.duration),quantity:Number(l.quantity),discountBps:taxBasisPoints(l.discountPercent),taxBps:taxBasisPoints(l.taxPercent)};
  });
  const base=quotePayload({...f,serviceId:lines[0].serviceId,duration:lines[0].duration,taxPercent:lines[0].taxPercent},creationKey,now);
  return {clientId:base.clientId,propertyId:base.propertyId,creationKey:base.creationKey,notes:base.notes,expiresAt:base.expiresAt,discountBps:taxBasisPoints(discountPercent),lines:normalized};
}
export type QuoteRequest = ReturnType<typeof quotePayload> | ReturnType<typeof multilineQuotePayload>;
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
