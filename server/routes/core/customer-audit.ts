// Append a customer mutation receipt to the existing audit log, on the same pinned tenant transaction.
import type { TenantQueryClient } from "../../infrastructure/database/tenant-context";
import type { AuditAction } from "../../services/audit-log";

export type CustomerAuditAction = Extract<AuditAction,
  "client.create" | "client.update" | "client.delete" | "property.create" | "property.update" | "property.delete">;

export const CUSTOMER_AUDIT_SQL = `INSERT INTO public.audit_logs
  (company_id, user_id, action, resource_type, resource_id, metadata, severity)
  VALUES ($1::uuid, $2, $3, $4, $5, $6::jsonb, 'info')`;

/** No audit queue, no customer contents, and no separate DB connection. A rejected insert must abort the mutation. */
export async function recordCustomerMutation<T extends { id: string }>(
  client: Pick<TenantQueryClient, "query">,
  actorId: string | undefined,
  companyId: string,
  action: CustomerAuditAction,
  row: T | null | undefined,
): Promise<T | null> {
  if (!row) return null;
  if (!actorId || !row.id) throw new Error("Customer audit requires actor and resource");
  const resourceType = action.startsWith("client.") ? "client" : "property";
  try {
    await client.query(CUSTOMER_AUDIT_SQL, [
      companyId, actorId, action, resourceType, row.id, JSON.stringify({ companyId }),
    ]);
  } catch (cause) {
    // A failed audit FK must not be mistaken for a customer's business-record FK conflict.
    throw new Error("Customer mutation audit failed", { cause });
  }
  return row;
}
