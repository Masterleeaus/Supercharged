/**
 * Native overdue schedule composition (#613). Called by the existing trusted
 * scheduler, not a route or timer. Activation is explicit and never resets a
 * cursor. Each operation commits separately; the durable runner owns effects.
 * Caller resolves the business timezone and current entitlement server-side.
 * Do not mount until the effect receipt migration and policy are deployed.
 */
import { withTenant } from '../../infrastructure/database/tenant-context.ts';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import { canonicalJson } from '../runtime/idempotency.ts';
import { createCalendarCursorStore, type CalendarCursor } from './calendar-cursor-store.ts';
import { recoverCalendarTask, type CalendarRecoveryResult } from './calendar-recovery.ts';
import { createDefinitionStore } from './definition-store.ts';
import { createDurableClaims } from './durable-claims.ts';
import { dueWallClockSlots } from './schedule-slots.ts';
import { runTenantOverdueReview, type OverdueActivation, type TenantOverdueRunnerDeps } from './tenant-overdue-runner.ts';
import { getTemplate } from './templates.ts';

const TASK = 'overdue-invoice-check';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function boundary(companyId: string, deps: TenantOverdueRunnerDeps) {
  if (typeof companyId !== 'string' || !UUID.test(companyId) ||
      typeof deps.authorize !== 'function' || typeof deps.now !== 'function') throw Error('overdue_schedule_scope_required');
  function transaction<T>(work: (db: SqlExecutor) => Promise<T>): Promise<T> {
    return withTenant(deps.pool,companyId,client=>work({
      async query(sql,values) {return {rows:(await client.query<Record<string,unknown>>(sql,[...values])).rows,rowCount:null};},
    }),{appRole:'desk_app'});
  }
  async function authorized<T>(expected: OverdueActivation, work: (db: SqlExecutor)=>Promise<T>): Promise<T | null> {
    // Resolve entitlement outside the transaction; then pin that exact head,
    // canonical template and current membership while doing the cursor write.
    const current = await transaction(db=>createDefinitionStore(db).current(companyId,TASK));
    if (!current || current.head.state !== 'active' || current.head.revision !== expected.headRevision ||
        current.head.currentVersion !== expected.version) return null;
    const {head,definition} = current;
    const template = getTemplate(TASK);
    if (!template || canonicalJson(definition) !== canonicalJson(template)) throw Error('overdue_schedule_definition_not_supported');
    if (await deps.authorize({companyId,ownerUserId:head.ownerUserId}) !== true) throw Error('overdue_schedule_authorization_denied');
    return transaction(async db=>{
      const rows = (await db.query('SELECT revision,current_version,owner_user_id,state FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR SHARE',[companyId,TASK])).rows;
      if (rows.length !== 1 || rows[0].revision !== head.revision || rows[0].current_version !== head.currentVersion ||
          rows[0].owner_user_id !== head.ownerUserId || rows[0].state !== 'active') return null;
      const role = (await db.query('SELECT public.business_actor_role($1,$2) AS role',[companyId,head.ownerUserId])).rows;
      if (role.length !== 1 || !['owner','admin'].includes(String(role[0].role))) throw Error('overdue_schedule_authorization_denied');
      const ready = (await db.query("SELECT to_regclass('public.smart_task_effect_receipts') IS NOT NULL AS ready",[])).rows;
      if (ready.length !== 1 || ready[0].ready !== true) throw Error('overdue_schedule_effect_migration_missing');
      return work(db);
    });
  }
  return {transaction,authorized};
}

/** Register a verified active head and trusted business timezone once. */
export async function initializeTenantOverdueSchedule(companyId: string, activation: OverdueActivation,
    timezone: string, deps: TenantOverdueRunnerDeps): Promise<CalendarCursor | null> {
  const {authorized} = boundary(companyId,deps);
  if (!activation || !Number.isSafeInteger(activation.headRevision) || activation.headRevision < 1 ||
      typeof activation.version !== 'string') throw Error('overdue_schedule_activation_required');
  return authorized(activation,db=>createCalendarCursorStore(db).initialize(companyId,TASK,activation.headRevision,timezone));
}

/** One bounded recovery tick; never activates tasks, accepts a user slot or creates a timer. */
export async function tickTenantOverdueSchedule(companyId: string,deps: TenantOverdueRunnerDeps): Promise<CalendarRecoveryResult> {
  const {transaction,authorized} = boundary(companyId,deps);
  const now = deps.now();
  if (!Number.isSafeInteger(now) || now < 0) throw Error('overdue_schedule_clock_invalid');
  const clock = await transaction(async db=>(await db.query("SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint::text AS ms",[])).rows);
  const dbNow = Number(clock[0]?.ms);
  if (clock.length !== 1 || !Number.isSafeInteger(dbNow) || dbNow < 0) throw Error('overdue_schedule_clock_invalid');
  const through = Math.min(now,dbNow);
  const activation = (cursor: CalendarCursor): OverdueActivation=>({version:cursor.version,headRevision:cursor.headRevision});
  const assertScope = (co:string,id:string) => {
    if (co !== companyId || id !== TASK) throw Error('overdue_schedule_scope_mismatch');
  };
  return recoverCalendarTask(companyId,TASK,through,{
    cursors:{
      async current(co,id) {
        assertScope(co,id);
        const cursor = await transaction(db=>createCalendarCursorStore(db).current(co,id));
        if (!cursor) return null;
        return authorized(activation(cursor),db=>createCalendarCursorStore(db).current(co,id));
      },
      advance(expected,t) {
        assertScope(expected.companyId,expected.taskId);
        return authorized(activation(expected),db=>createCalendarCursorStore(db).advance(expected,t));
      },
    },
    claims:{get(co,key) {
      assertScope(co,TASK);
      return transaction(db=>createDurableClaims(db).get(co,key));
    }},
    async dispatch(expected,slot) {
      assertScope(expected.companyId,expected.taskId);
      // Only the original canonical due slot within this bounded window is
      // eligible. The native runner rechecks the head at each domain effect.
      if (!dueWallClockSlots(expected.schedule,expected.watermark,through)
          .some(s=>s.ref===slot.ref && s.dueAt===slot.dueAt && s.localDate===slot.localDate)) {
        throw Error('overdue_schedule_slot_mismatch');
      }
      await runTenantOverdueReview(companyId,slot.ref,activation(expected),deps);
    },
  });
}
