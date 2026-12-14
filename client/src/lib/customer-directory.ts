// Canonical customer directory, not the communications contact list.
// The server derives company scope exclusively from the authenticated session.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const customersPath = "/api/desk/clients";
export function customerPath(id: string): string {
  if (!UUID.test(id)) throw new Error("Invalid customer identifier");
  return customersPath + "/" + id;
}
export function propertiesPath(customerId: string, propertyId?: string): string {
  const path = customerPath(customerId) + "/properties";
  if (propertyId === undefined) return path;
  if (!UUID.test(propertyId)) throw new Error("Invalid property identifier");
  return path + "/" + propertyId;
}
export function customerSearchPath(search: string): string {
  const value = search.trim();
  if (value.length > 120) throw new Error("Search is too long");
  return value ? customersPath + "?search=" + encodeURIComponent(value) : customersPath;
}
export type CustomerFields = { name: string; email: string; phone: string; notes: string };
export type PropertyFields = { name: string; address: string; city: string; state: string; zip: string; notes: string };
export type Customer = { id: string; companyId: string; name: string; email: string | null; phone: string | null; notes: string | null };
export type Property = { id: string; companyId: string; clientId: string; name: string | null; address: string; city: string | null; state: string | null; zip: string | null; notes: string | null };
export type CustomerDetail = Customer & { properties: Property[] };
export const emptyCustomer = (): CustomerFields => ({ name: "", email: "", phone: "", notes: "" });
export const emptyProperty = (): PropertyFields => ({ name: "", address: "", city: "", state: "", zip: "", notes: "" });
export const customerFields = (row: Customer): CustomerFields => ({ name: row.name, email: row.email ?? "", phone: row.phone ?? "", notes: row.notes ?? "" });
export const propertyFields = (row: Property): PropertyFields => ({ name: row.name ?? "", address: row.address, city: row.city ?? "", state: row.state ?? "", zip: row.zip ?? "", notes: row.notes ?? "" });
export function customerPayload(value: CustomerFields) {
  return { name: value.name.trim(), email: value.email.trim() || null, phone: value.phone.trim() || null, notes: value.notes.trim() || null };
}
export function propertyPayload(value: PropertyFields) {
  return { name: value.name.trim() || null, address: value.address.trim(), city: value.city.trim() || null, state: value.state.trim() || null, zip: value.zip.trim() || null, notes: value.notes.trim() || null };
}
export const canRemoveCustomer = (role: string | null | undefined): boolean => role === "owner" || role === "admin";
export function scopedRows<T extends { companyId: string }>(rows: T[], companyId: string): T[] {
  if (!Array.isArray(rows) || rows.some(row => row.companyId !== companyId)) throw new Error("Company changed. Reload the workspace.");
  return rows;
}
