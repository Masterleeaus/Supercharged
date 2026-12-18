/**
 * Owner settings boundary for a supported daily review outcome (#613/#732):
 * overdue invoices by default, or another ReviewTaskSpec such as quote follow-up.
 * Only the canonical template can be activated. The activation head and
 * calendar cursor are committed together; a pause never needs entitlement.
 * A trusted server caller supplies session identity, current policy and the
 * business timezone. This module does not mount an HTTP route or a timer.
 */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import { reviewDefinition, reviewMinimum, nextOverdueVersion, validOverdueMinimum } from './overdue-configuration.ts';
import { OVERDUE_REVIEW_SPEC, type ReviewTaskSpec } from './review-task-spec.ts';
import { createDefinitionStore, type DefinitionHead } from './definition-store.ts';
import { createCalendarCursorStore, type CalendarCursor } from './calendar-cursor-store.ts';
import { getTemplate } from './templates.ts';
import type { SmartTaskDefinition } from './types.ts';
import type { CheckpointPhase } from './durable-claims.ts';
import type { TenantOverdueRunnerDeps } from './tenant-overdue-runner.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ACTOR = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

export interface OverdueSettingsDeps {
  pool: TenantPool;
  authorize: TenantOverdueRunnerDeps['authorize'];
  /** Resolve canonical business timezone, not an arbitrary request value. */
  timezone(companyId: string): Promise<string>;
}
export interface OverdueSettingsScope { companyId: string; actorUserId: string; }
export interface OverdueSettingsView {
  taskId: string;
  state: 'not_configured' | DefinitionHead['state'];
  revision: number | null;
  version: string | null;
  scheduleRegistered: boolean;
  timezone: string | null;
  at: string;
  minimumCount:number;
  customerContact: false;
}
export interface OverdueRunHistoryRow {
  runRef:string;
  version:string;
  phase:CheckpointPhase;
  createdAt:string;
  updatedAt:string;
}
const HISTORY_PHASES:readonly CheckpointPhase[]=['ready','executing','awaiting_approval','completed','failed','cancelled','uncertain'];
function historyRow(row:Record<string,unknown>):OverdueRunHistoryRow {
  if(typeof row.run_key!=='string'||!(/^[0-9a-f]{64}$/).test(row.run_key)||
    typeof row.task_version!=='string'||!(/^\d+\.\d+\.\d+$/).test(row.task_version)||row.task_version.length>64||
    !HISTORY_PHASES.includes(row.phase as CheckpointPhase)) throw Error('Invalid stored run history');
  const instant=(value:unknown)=>{
    if(!(value instanceof Date)&&typeof value!=='string')throw Error('Invalid stored run timestamp');
    return new Date(value).toISOString();
  };
  const createdAt=instant(row.created_at),updatedAt=instant(row.updated_at);
  if(Date.parse(updatedAt)<Date.parse(createdAt))throw Error('Invalid stored run chronology');
  return {runRef:row.run_key,version:row.task_version,phase:row.phase as CheckpointPhase,createdAt,updatedAt};
}
export type OverdueSettingsChange =
  | { action: 'activate'; expectedRevision: number | null; confirmed: true }
  | { action: 'pause'; expectedRevision: number };
export type OverdueSettingsErrorCode = 'invalid_scope' | 'invalid_change' | 'forbidden' | 'conflict' |
  'unsupported_definition' | 'unavailable' | 'activation_requires_pause';
export class OverdueSettingsError extends Error {
  readonly code: OverdueSettingsErrorCode;
  constructor(code: OverdueSettingsErrorCode) {super(code);this.name='OverdueSettingsError';this.code=code;}
}
function invalid(code: OverdueSettingsErrorCode): never {throw new OverdueSettingsError(code);}
function validateChange(input: OverdueSettingsChange): OverdueSettingsChange {
  if (!input || typeof input !== 'object' || Object.getPrototypeOf(input) !== Object.prototype) return invalid('invalid_change');
  const own = Object.getOwnPropertyDescriptors(input);
  const keys = Reflect.ownKeys(input);
  if (keys.some(key=>typeof key !== 'string' || !['action','expectedRevision','confirmed'].includes(key))) return invalid('invalid_change');
  if (Object.values(own).some(d=>!d.enumerable || !Object.hasOwn(d,'value'))) return invalid('invalid_change');
  const action: unknown = own.action?.value, rev: unknown = own.expectedRevision?.value;
  const revisionOk = typeof rev === 'number' && Number.isInteger(rev) && rev > 0 && rev < 2147483647;
  if (action==='activate' && keys.length===3 && own.confirmed?.value===true && (rev===null || revisionOk)) {
    return {action,expectedRevision:rev as number|null,confirmed:true};
  }
  if (action==='pause' && keys.length===2 && revisionOk) return {action,expectedRevision:rev as number};
  return invalid('invalid_change');
}

export function createOverdueSettings(scope: OverdueSettingsScope, deps: OverdueSettingsDeps, spec: ReviewTaskSpec = OVERDUE_REVIEW_SPEC) {
  const {companyId,actorUserId}=scope;
  const TASK=spec.taskId;
  const overdueMinimum=(definition:SmartTaskDefinition)=>reviewMinimum(spec,definition);
  const overdueDefinition=(version:string,minimumCount:number)=>reviewDefinition(spec,version,minimumCount);
  function view(head: DefinitionHead | null, cursor: CalendarCursor | null, minimumCount=1): OverdueSettingsView {
    return {taskId:TASK,state:head?.state ?? 'not_configured',revision:head?.revision ?? null,
      version:head?.currentVersion ?? null,scheduleRegistered:cursor !== null,
      timezone:cursor?.schedule.timezone ?? null,at:spec.at,minimumCount,customerContact:false};
  }
  if (typeof companyId!=='string' || !UUID.test(companyId) ||
      typeof actorUserId!=='string' || !ACTOR.test(actorUserId)) invalid('invalid_scope');
  const template = getTemplate(TASK);
  if (!template) return invalid('unavailable');

  function transaction<T>(work:(db:SqlExecutor)=>Promise<T>):Promise<T> {
    return withTenant(deps.pool,companyId,client=>work({
      async query(sql,values){return {rows:(await client.query<Record<string,unknown>>(sql,[...values])).rows,rowCount:null};},
    }),{appRole:'desk_app'});
  }
  async function role(db:SqlExecutor,userId:string):Promise<void> {
    const rows=(await db.query('SELECT public.business_actor_role($1,$2) AS role',[companyId,userId])).rows;
    if (rows.length!==1 || !['owner','admin'].includes(String(rows[0].role))) invalid('forbidden');
  }
  async function read(db:SqlExecutor) {
    await role(db,actorUserId);
    return createDefinitionStore(db).current(companyId,TASK);
  }
  function supported(current: Awaited<ReturnType<ReturnType<typeof createDefinitionStore>['current']>>): void {
    if (current && overdueMinimum(current.definition)===null) invalid('unsupported_definition');
  }
  return {
    async versions(){
      return transaction(async db=>{
        await role(db,actorUserId);
        await db.query('SELECT task_id FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR SHARE',[companyId,TASK]);
        const current=await createDefinitionStore(db).current(companyId,TASK);supported(current);
        const rows=await db.query("SELECT version,definition,created_at FROM public.smart_task_definitions WHERE company_id=$1 AND task_id=$2 ORDER BY string_to_array(version,'.')::integer[] DESC LIMIT 20",[companyId,TASK]);
        const versions=rows.rows.map(row=>{
          const definition=row.definition as SmartTaskDefinition;
          const minimumCount=overdueMinimum(definition);
          if(minimumCount===null||definition.version!==row.version||typeof row.version!=='string'||
            (!(row.created_at instanceof Date)&&typeof row.created_at!=='string'))return invalid('unsupported_definition');
          return {version:row.version,minimumCount,createdAt:new Date(row.created_at instanceof Date?row.created_at.getTime():row.created_at).toISOString()};
        });
        if((versions[0]?.version??null)!==(current?.head.currentVersion??null))return invalid('conflict');
        return {revision:current?.head.revision??null,currentVersion:current?.head.currentVersion??null,versions};
      });
    },
    async restore(input:unknown):Promise<OverdueSettingsView>{
      if(!input||typeof input!=='object'||Object.getPrototypeOf(input)!==Object.prototype||Reflect.ownKeys(input).length!==3||
        !Object.hasOwn(input,'version')||!Object.hasOwn(input,'expectedRevision')||!Object.hasOwn(input,'confirmed')||
        Object.values(Object.getOwnPropertyDescriptors(input)).some(d=>!d.enumerable||!Object.hasOwn(d,'value')))return invalid('invalid_change');
      const v=input as {version:unknown;expectedRevision:unknown;confirmed:unknown};
      if(v.confirmed!==true||typeof v.version!=='string'||!/^1\.0\.(0|[1-9][0-9]{0,8})$/.test(v.version)||
        typeof v.expectedRevision!=='number'||!Number.isInteger(v.expectedRevision)||v.expectedRevision<1||v.expectedRevision>=2147483647)return invalid('invalid_change');
      const historicalVersion=v.version;
      return transaction(async db=>{
        await db.query('SELECT task_id FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR UPDATE',[companyId,TASK]);
        const current=await read(db);supported(current);
        if(!current||current.head.revision!==v.expectedRevision||current.head.currentVersion===historicalVersion)return invalid('conflict');
        if(current.head.state!=='draft'&&current.head.state!=='paused')return invalid('activation_requires_pause');
        const store=createDefinitionStore(db),historical=await store.historical(companyId,TASK,historicalVersion);
        const minimumCount=historical?overdueMinimum(historical):null;
        if(minimumCount===null)return invalid('unsupported_definition');
        const head=await store.replace(companyId,actorUserId,current.head,overdueDefinition(nextOverdueVersion(current.head.currentVersion),minimumCount));
        if(!head)return invalid('conflict');
        return view(head,null,minimumCount);
      });
    },
    async history():Promise<OverdueRunHistoryRow[]> {
      return transaction(async db=>{
        await role(db,actorUserId);
        const result=await db.query('SELECT run_key,task_version,phase,created_at,updated_at FROM public.smart_task_run_claims WHERE company_id=$1 AND task_id=$2 ORDER BY updated_at DESC,run_key DESC LIMIT 20',[companyId,TASK]);
        return result.rows.map(historyRow);
      });
    },
    async get():Promise<OverdueSettingsView> {
      return transaction(async db=>{
        const current=await read(db);
        supported(current);
        const cursor=current?.head.state==='active' ? await createCalendarCursorStore(db).current(companyId,TASK) : null;
        return view(current?.head??null,cursor,current?overdueMinimum(current.definition)??1:1);
      });
    },
    async configure(input:unknown):Promise<OverdueSettingsView>{
      if(!input||typeof input!=='object'||Object.getPrototypeOf(input)!==Object.prototype||Reflect.ownKeys(input).length!==3||
        !Object.hasOwn(input,'minimumCount')||!Object.hasOwn(input,'expectedRevision')||!Object.hasOwn(input,'confirmed')||
        Object.values(Object.getOwnPropertyDescriptors(input)).some(d=>!d.enumerable||!Object.hasOwn(d,'value')))return invalid('invalid_change');
      const v=input as {minimumCount:unknown;expectedRevision:unknown;confirmed:unknown};
      if(v.confirmed!==true||!validOverdueMinimum(v.minimumCount)||
        !(v.expectedRevision===null||(typeof v.expectedRevision==='number'&&Number.isInteger(v.expectedRevision)&&v.expectedRevision>0&&v.expectedRevision<2147483647)))return invalid('invalid_change');
      const minimumCount=v.minimumCount;
      return transaction(async db=>{
        await db.query('SELECT task_id FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR UPDATE',[companyId,TASK]);
        const current=await read(db);supported(current);
        if((current?.head.revision??null)!==v.expectedRevision)return invalid('conflict');
        if(current&&current.head.state!=='draft'&&current.head.state!=='paused')return invalid('activation_requires_pause');
        const store=createDefinitionStore(db);
        let head=current?.head??await store.create(companyId,actorUserId,template);
        if(!head)return invalid('conflict');
        if((current?overdueMinimum(current.definition):1)!==minimumCount){
          head=await store.replace(companyId,actorUserId,head,overdueDefinition(nextOverdueVersion(head.currentVersion),minimumCount));
          if(!head)return invalid('conflict');
        }
        return view(head,null,minimumCount);
      });
    },
    async change(input:OverdueSettingsChange):Promise<OverdueSettingsView> {
      const change=validateChange(input);
      // No policy/provider dependency for safe pause. In particular a revoked
      // subscription must never stop a live owner/admin from disabling a task.
      if (change.action==='pause') return transaction(async db=>{
        const current=await read(db);
        if (!current || current.head.revision!==change.expectedRevision || current.head.state!=='active') return invalid('conflict');
        const paused=await createDefinitionStore(db).move(companyId,TASK,change.expectedRevision,'paused');
        if (!paused) return invalid('conflict');
        return view(paused,null,overdueMinimum(current.definition)??1);
      });
      // Resolve policy/timezone outside the pinned write transaction, then
      // recheck the exact head and live membership in the transaction.
      const initial=await transaction(read);
      supported(initial);
      if ((initial?.head.revision??null)!==change.expectedRevision) return invalid('conflict');
      const owner=initial?.head.ownerUserId??actorUserId;
      if (typeof deps.authorize!=='function' || typeof deps.timezone!=='function') return invalid('unavailable');
      if (await deps.authorize({companyId,ownerUserId:owner})!==true ||
          await deps.authorize({companyId,ownerUserId:owner,action:spec.readAction})!==true ||
          await deps.authorize({companyId,ownerUserId:owner,action:'staff_tasks.create'})!==true) return invalid('forbidden');
      const timezone=await deps.timezone(companyId);
      if (typeof timezone!=='string' || timezone.length===0 || timezone.length>64) return invalid('unavailable');
      return transaction(async db=>{
        const current=await read(db);
        supported(current);
        if ((current?.head.revision??null)!==change.expectedRevision ||
            (current?.head.ownerUserId??actorUserId)!==owner ||
            (current?.head.currentVersion??null)!==(initial?.head.currentVersion??null)) return invalid('conflict');
        if (owner!==actorUserId) await role(db,owner);
        const ready=(await db.query("SELECT to_regclass('public.smart_task_effect_receipts') IS NOT NULL AND to_regclass('public.smart_task_calendar_cursors') IS NOT NULL AS ready",[])).rows;
        if (ready.length!==1 || ready[0].ready!==true) return invalid('unavailable');
        const definitions=createDefinitionStore(db), cursors=createCalendarCursorStore(db);
        let head=current?.head??null;
        if (head?.state==='active') {
          const existing=await cursors.current(companyId,TASK);
          // Never repair a partial historical activation by retroactively
          // initializing an old watermark. Explicit pause/resume is required.
          if (!existing || existing.headRevision!==head.revision || existing.schedule.timezone!==timezone) return invalid('activation_requires_pause');
          return view(head,existing,current?overdueMinimum(current.definition)??1:1);
        }
        if (!head) {
          head=await definitions.create(companyId,owner,template);
          if (!head) return invalid('conflict');
        }
        if (head.state!=='draft' && head.state!=='paused') return invalid('conflict');
        const active=await definitions.move(companyId,TASK,head.revision,'active');
        if (!active) return invalid('conflict');
        const cursor=await cursors.initialize(companyId,TASK,active.revision,timezone);
        if (!cursor || cursor.headRevision!==active.revision || cursor.version!==active.currentVersion) return invalid('unavailable');
        return view(active,cursor,current?overdueMinimum(current.definition)??1:1);
      });
    },
  };
}
