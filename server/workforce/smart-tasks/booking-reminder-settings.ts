/**
 * #613 — Booking reminder Smart Task. The owner's confirmed activation is the standing go-ahead for the existing
 * reminder dispatcher (server/modules/chatbot/booking-providers/reminders.ts) to email customers with a confirmed
 * booking for this company. No new scheduler or sender: the chatbot workers' "reminders" job asks
 * isBookingReminderActive before it calls runDue, and every email still passes the pre-send gate (consent,
 * suppression and quiet hours). Pausing stops the next tick from sending.
 */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import { canonicalJson } from '../runtime/idempotency.ts';
import { createDefinitionStore, type DefinitionHead } from './definition-store.ts';
import { getTemplate } from './templates.ts';
import type { SmartTaskDefinition } from './types.ts';

export const BOOKING_REMINDER_TASK = 'booking-confirmation-reminder';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ACTOR = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

export class BookingReminderSettingsError extends Error {
  constructor(public readonly code: 'forbidden' | 'conflict' | 'invalid') { super(code); }
}
export interface BookingReminderScope { companyId: string; actorUserId: string }
/** What the reminder sends, as built in workers/boot.ts. Reported so the owner sees what they switch on. */
export interface BookingReminderDelivery { channel: 'email'; leadMinutes: number }
export interface BookingReminderSettingsDeps {
  pool: TenantPool;
  delivery: BookingReminderDelivery;
  /** True when this server runs the reminders job (workers and reminders flags on, pre-send gate present). */
  available: () => boolean;
}
export interface BookingReminderSettingsView {
  companyId: string; taskId: typeof BOOKING_REMINDER_TASK;
  state: 'not_configured' | DefinitionHead['state']; revision: number | null; version: string | null;
  available: boolean; channel: 'email'; leadMinutes: number;
  consentChecked: true; quietHoursChecked: true; oncePerBooking: true;
}
export type BookingReminderChange = { action: 'activate' | 'pause'; expectedRevision: number | null; confirmed: true };

function template(): SmartTaskDefinition {
  const t = getTemplate(BOOKING_REMINDER_TASK);
  if (!t) throw new Error('booking reminder template missing');
  return t;
}
/** Only the shipped template is honoured. A stored definition that differs never authorizes sending. */
function canonical(definition: SmartTaskDefinition): boolean {
  return canonicalJson(definition) === canonicalJson(template());
}
function executor(client: { query: <R>(sql: string, values?: unknown[]) => Promise<{ rows: R[] }> }): SqlExecutor {
  return { async query(sql, values) { return { rows: (await client.query<Record<string, unknown>>(sql, [...values])).rows, rowCount: null }; } };
}
async function requireManager(db: SqlExecutor, companyId: string, actor: string) {
  const rows = (await db.query('SELECT public.business_actor_role($1,$2) AS role', [companyId, actor])).rows;
  if (rows.length !== 1 || !['owner', 'admin'].includes(String(rows[0].role))) throw new BookingReminderSettingsError('forbidden');
}
function validScope(s: BookingReminderScope) {
  if (!s || typeof s.companyId !== 'string' || !UUID.test(s.companyId) || typeof s.actorUserId !== 'string' || !ACTOR.test(s.actorUserId)) {
    throw new BookingReminderSettingsError('invalid');
  }
}
async function currentHead(db: SqlExecutor, companyId: string) {
  const current = await createDefinitionStore(db).current(companyId, BOOKING_REMINDER_TASK);
  if (current && !canonical(current.definition)) throw new BookingReminderSettingsError('conflict');
  return current?.head ?? null;
}
function view(deps: BookingReminderSettingsDeps, companyId: string, head: DefinitionHead | null): BookingReminderSettingsView {
  return {
    companyId, taskId: BOOKING_REMINDER_TASK, state: head?.state ?? 'not_configured', revision: head?.revision ?? null,
    version: head?.currentVersion ?? null, available: deps.available() === true, channel: deps.delivery.channel,
    leadMinutes: deps.delivery.leadMinutes, consentChecked: true, quietHoursChecked: true, oncePerBooking: true,
  };
}

export function createBookingReminderSettings(scope: BookingReminderScope, deps: BookingReminderSettingsDeps) {
  validScope(scope);
  const tx = <T>(work: (db: SqlExecutor) => Promise<T>) => withTenant(deps.pool, scope.companyId, async client => {
    const db = executor(client as never);
    await requireManager(db, scope.companyId, scope.actorUserId);
    return work(db);
  }, { appRole: 'desk_app' });
  return {
    get: () => tx(async db => view(deps, scope.companyId, await currentHead(db, scope.companyId))),
    change: (input: unknown) => {
      if (!input || typeof input !== 'object' || Object.getPrototypeOf(input) !== Object.prototype || Reflect.ownKeys(input).length !== 3 ||
          !['action', 'expectedRevision', 'confirmed'].every(k => Object.hasOwn(input, k))) throw new BookingReminderSettingsError('invalid');
      const v = input as BookingReminderChange;
      if (v.confirmed !== true || !['activate', 'pause'].includes(v.action) ||
          (v.expectedRevision !== null && (!Number.isInteger(v.expectedRevision) || v.expectedRevision < 1 || v.expectedRevision >= 2147483647)) ||
          (v.action === 'pause' && v.expectedRevision === null)) throw new BookingReminderSettingsError('invalid');
      return tx(async db => {
        await db.query('SELECT task_id FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR UPDATE', [scope.companyId, BOOKING_REMINDER_TASK]);
        let head = await currentHead(db, scope.companyId);
        if ((head?.revision ?? null) !== v.expectedRevision) throw new BookingReminderSettingsError('conflict');
        const store = createDefinitionStore(db);
        if (v.action === 'pause') {
          if (!head || head.state !== 'active') throw new BookingReminderSettingsError('conflict');
          head = await store.move(scope.companyId, BOOKING_REMINDER_TASK, head.revision, 'paused');
        } else {
          if (head && head.state !== 'draft' && head.state !== 'paused') throw new BookingReminderSettingsError('conflict');
          if (!head) head = await store.create(scope.companyId, scope.actorUserId, template());
          if (!head) throw new BookingReminderSettingsError('conflict');
          // The stored owner must still manage this company when the task goes live.
          await requireManager(db, scope.companyId, head.ownerUserId);
          head = await store.move(scope.companyId, BOOKING_REMINDER_TASK, head.revision, 'active');
        }
        if (!head) throw new BookingReminderSettingsError('conflict');
        return view(deps, scope.companyId, head);
      });
    },
  };
}

/**
 * The worker's per-company check, read fresh on every tick. True only when the head is active, the stored
 * definition is the shipped template, and its owner still manages the company. Any error reads as false, so a
 * broken read never sends.
 */
export async function isBookingReminderActive(pool: TenantPool, companyId: string): Promise<boolean> {
  if (typeof companyId !== 'string' || !UUID.test(companyId)) return false;
  try {
    return await withTenant(pool, companyId, async client => {
      const db = executor(client as never);
      const current = await createDefinitionStore(db).current(companyId, BOOKING_REMINDER_TASK);
      if (!current || current.head.state !== 'active' || !canonical(current.definition)) return false;
      const rows = (await db.query('SELECT public.business_actor_role($1,$2) AS role', [companyId, current.head.ownerUserId])).rows;
      return rows.length === 1 && ['owner', 'admin'].includes(String(rows[0].role));
    }, { appRole: 'desk_app' });
  } catch {
    return false;
  }
}
