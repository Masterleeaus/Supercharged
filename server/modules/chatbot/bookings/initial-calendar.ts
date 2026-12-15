// First-calendar onboarding uses the canonical booking query builders on the
// caller's pinned transaction. No second calendar store or provider setup.
import { drizzle } from "drizzle-orm/node-postgres";
import type { PoolClient } from "pg";
import type { TenantQueryClient } from "../../../infrastructure/database/tenant-context.ts";
import { confirmedStarterCalendar } from "../../business/onboarding-starter.mjs";
import { ChatbotError, requireCompanyId } from "../chatbot-scope.ts";
import { bookingQueries } from "./drizzle-booking-storage.ts";
import { validateCalendarInput } from "./validation.ts";

export interface InitialCalendarView {
  companyId: string; id: number; name: string; timezone: string;
}
export type InitialCalendarResult = {
  state: "created" | "existing"; calendar: InitialCalendarView | null;
};

export async function ensureInitialCalendar(client: TenantQueryClient, companyId: string, actorId: string, input: unknown): Promise<InitialCalendarResult> {
  const scope = requireCompanyId(companyId);
  if (typeof actorId !== "string" || !actorId || actorId.length > 255) throw new ChatbotError("Authentication required", 401);
  const role = (await client.query<{role: unknown}>("SELECT public.business_actor_role($1,$2) AS role", [scope,actorId])).rows[0]?.role;
  if (role !== "owner" && role !== "admin") throw new ChatbotError("Business administrator required", 403);
  const confirmed = validateCalendarInput(confirmedStarterCalendar(input));
  // withTenant supplies a real checked-out pg Client; Drizzle reuses that
  // connection and does not open another transaction or pool connection.
  const db = drizzle(client as unknown as PoolClient);
  await bookingQueries.lockCalendarCreation(db, scope);
  const existing = await bookingQueries.firstCalendars(db, scope);
  const view = (row: (typeof existing)[number]): InitialCalendarView => {
    if (row.companyId !== scope || !Number.isSafeInteger(row.calendarNumber) || row.calendarNumber < 1) throw new Error("Calendar scope mismatch");
    return {companyId:scope,id:row.calendarNumber,name:row.name,timezone:row.timezone};
  };
  if (existing.length > 0) return {state:"existing",calendar:existing.length === 1 ? view(existing[0]!) : null};
  const rows = await bookingQueries.insertCalendar(db, scope, confirmed, new Date());
  if (rows.length !== 1) throw new Error("Calendar creation unavailable");
  return {state:"created",calendar:view(rows[0]!)};
}
