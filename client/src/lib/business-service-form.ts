// The business API owns catalogue records and prices; the client only prepares validated input.
export const servicesPath = "/api/desk/business/services";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type Service = {
  id: string; companyId: string; name: string; description: string | null;
  pricingMode: "fixed" | "hourly"; rateCents: number; currency: string;
  durationMinutes: number; active: boolean; version: number;
};
export type ServiceFields = { name: string; description: string; pricingMode: "fixed" | "hourly"; rate: string; currency: string; duration: string; active: boolean };
export function servicePath(id: string) {
  if (!UUID.test(id)) throw new Error("Invalid service identifier");
  return servicesPath + "/" + id;
}
export function rateToCents(value: string): number {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error("Enter a non-negative rate with at most two decimal places.");
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (cents > 100000000) throw new Error("Rate exceeds the supported maximum.");
  return cents;
}
export function rateText(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > 100000000) throw new Error("Invalid stored rate");
  return Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");
}
export function emptyService(): ServiceFields {
  return { name: "", description: "", pricingMode: "fixed", rate: "", currency: "", duration: "60", active: true };
}
export function serviceFields(service: Service): ServiceFields {
  return { name: service.name, description: service.description ?? "", pricingMode: service.pricingMode, rate: rateText(service.rateCents), currency: service.currency, duration: String(service.durationMinutes), active: service.active };
}
export function servicePayload(fields: ServiceFields, expectedVersion?: number) {
  const name = fields.name.trim(), description = fields.description.trim(), currency = fields.currency.trim().toUpperCase();
  if (!name || name.length > 200 || description.length > 5000) throw new Error("Check the service name and description.");
  if (!["fixed", "hourly"].includes(fields.pricingMode) || typeof fields.active !== "boolean") throw new Error("Invalid service settings.");
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Enter a three-letter currency code, such as AUD.");
  const durationMinutes = Number(fields.duration);
  if (!/^\d{1,3}$/.test(fields.duration) || !Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480) throw new Error("Duration must be 5–480 whole minutes.");
  if (expectedVersion !== undefined && (!Number.isInteger(expectedVersion) || expectedVersion < 1 || expectedVersion > 2147483646)) throw new Error("Reload the service before editing.");
  return { name, description: description || null, pricingMode: fields.pricingMode, rateCents: rateToCents(fields.rate), currency, durationMinutes, active: fields.active, ...(expectedVersion === undefined ? {} : { expectedVersion }) };
}
