/** #722 — native Job Completion outcome, manual by default. Uses the existing durable runner and stores. */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import { canonicalJson } from '../runtime/idempotency.ts';
import { createDefinitionStore, type DefinitionHead } from './definition-store.ts';
import { createDurableClaims, durableRunKey } from './durable-claims.ts';
import { runDurableSmartTask } from './durable-runner.ts';
import { createTenantRunnerPorts } from './tenant-runner-ports.ts';
import { getTemplate } from './templates.ts';
import {completionDefinition,completionMode,nextCompletionVersion} from './job-completion-mode.ts';
import type { ActionRequest } from './runner.ts';
import { readJobCompletionOutcome, ensureJobCompletionReviewEffects } from '../../modules/business/job-completion-outcome.mjs';

const TASK = 'job-completion', ACTION = 'jobs.completion_review';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
export class JobCompletionReviewError extends Error {
  constructor(public readonly code: 'forbidden' | 'not_found' | 'conflict' | 'invalid') { super(code); }
}
export interface JobCompletionSettingsScope { companyId: string; actorUserId: string }
export interface JobCompletionScope extends JobCompletionSettingsScope { jobId: string }
export type JobCompletionChange = { action: 'run' | 'pause'; expectedRevision: number | null; planKey: string; confirmed: true };
function validateCompany(s: JobCompletionSettingsScope) {
  if (typeof s.companyId !== 'string' || !UUID.test(s.companyId) || typeof s.actorUserId !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(s.actorUserId)) throw new JobCompletionReviewError('invalid');
}
async function role(db: SqlExecutor, co: string, actor: string) {
  const rows = (await db.query('SELECT public.business_actor_role($1,$2) AS role',[co,actor])).rows;
  if (rows.length !== 1 || !['owner','admin'].includes(String(rows[0].role))) throw new JobCompletionReviewError('forbidden');
}
function transaction<T>(pool: TenantPool, s: JobCompletionSettingsScope, work: (db: SqlExecutor)=>Promise<T>) {
  validateCompany(s);
  return withTenant(pool,s.companyId,async client=>{
    const db: SqlExecutor={async query(sql,values){
      return {rows:(await client.query<Record<string,unknown>>(sql,[...values])).rows,rowCount:null};
    }};
    await role(db,s.companyId,s.actorUserId);
    return work(db);
  },{appRole:'desk_app'});
}
function identity(s: JobCompletionScope, version: string, planKey: string) {
  return {companyId:s.companyId,taskId:TASK,taskVersion:version,kind:'manual' as const,ref:'job:'+s.jobId+':'+planKey};
}
async function currentDefinition(db: SqlExecutor,s: JobCompletionSettingsScope) {
  const current=await createDefinitionStore(db).current(s.companyId,TASK);
  const template=getTemplate(TASK);
  if(!template || (current && completionMode(current.definition)===null)) throw new JobCompletionReviewError('conflict');
  return {current,template};
}
export interface JobCompletionSettingsView {
  companyId:string; taskId:'job-completion'; manualOnly:boolean;
  state:'not_configured'|DefinitionHead['state']; revision:number|null; version:string|null;
  customerContact:false; automaticInvoice:false;
}
function settingsView(s:JobCompletionSettingsScope,head:DefinitionHead|null,manualOnly=true):JobCompletionSettingsView {
  return {companyId:s.companyId,taskId:TASK,manualOnly,state:head?.state??'not_configured',
    revision:head?.revision??null,version:head?.currentVersion??null,customerContact:false,automaticInvoice:false};
}
export async function getTenantJobCompletionSettings(pool:TenantPool,s:JobCompletionSettingsScope) {
  return transaction(pool,s,async db=>{
    const {current}=await currentDefinition(db,s);
    return settingsView(s,current?.head??null,!current||completionMode(current.definition)==='manual');
  });
}
// Only the existing canonical manual definition is installed. No run or job data
// is created here; the Jobs panel still requires a fresh reviewed job plan.
export type JobCompletionSettingsChange={action:'activate'|'pause';expectedRevision:number|null;confirmed:true};
export async function changeTenantJobCompletionSettings(pool:TenantPool,s:JobCompletionSettingsScope,input:unknown,automaticAvailable:()=>boolean=()=>false) {
  if(!input||typeof input!=='object'||Object.getPrototypeOf(input)!==Object.prototype||Reflect.ownKeys(input).length!==3||
    !Object.hasOwn(input,'action')||!Object.hasOwn(input,'confirmed')||!Object.hasOwn(input,'expectedRevision'))throw new JobCompletionReviewError('invalid');
  const v=input as JobCompletionSettingsChange;
  if(v.confirmed!==true||!['activate','pause'].includes(v.action)||
    (v.expectedRevision!==null&&(!Number.isInteger(v.expectedRevision)||v.expectedRevision<1||v.expectedRevision>=2147483647))||
    (v.action==='pause'&&v.expectedRevision===null))throw new JobCompletionReviewError('invalid');
  return transaction(pool,s,async db=>{
    await db.query('SELECT task_id FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR UPDATE',[s.companyId,TASK]);
    const {current,template}=await currentDefinition(db,s);
    let h=current?.head??null;
    if((h?.revision??null)!==v.expectedRevision)throw new JobCompletionReviewError('conflict');
    const definitions=createDefinitionStore(db);
    const manualOnly=!current||completionMode(current.definition)==='manual';
    if(v.action==='pause'){
      if(!h||h.state!=='active')throw new JobCompletionReviewError('conflict');
      h=await definitions.move(s.companyId,TASK,h.revision,'paused');
    }else{
      if(!manualOnly&&automaticAvailable()!==true)throw new JobCompletionReviewError('forbidden');
      if(h&&h.state!=='draft'&&h.state!=='paused')throw new JobCompletionReviewError('conflict');
      if(!h)h=await definitions.create(s.companyId,s.actorUserId,template);
      if(!h)throw new JobCompletionReviewError('conflict');
      await role(db,s.companyId,h.ownerUserId);
      h=await definitions.move(s.companyId,TASK,h.revision,'active');
    }
    if(!h)throw new JobCompletionReviewError('conflict');
    return settingsView(s,h,manualOnly);
  });
}
/** Mode selection is an independent confirmed revision change; it never activates. */
export async function configureTenantJobCompletionMode(pool:TenantPool,s:JobCompletionSettingsScope,input:unknown,automaticAvailable:()=>boolean=()=>false){
 if(!input||typeof input!=='object'||Object.getPrototypeOf(input)!==Object.prototype||Reflect.ownKeys(input).length!==3||
  !['mode','expectedRevision','confirmed'].every(k=>Object.hasOwn(input,k))||
  Object.values(Object.getOwnPropertyDescriptors(input)).some(d=>!d.enumerable||!Object.hasOwn(d,'value')))throw new JobCompletionReviewError('invalid');
 const v=input as {mode:unknown;expectedRevision:unknown;confirmed:unknown};
 if(v.confirmed!==true||(v.mode!=='manual'&&v.mode!=='automatic')||
    !(v.expectedRevision===null||(typeof v.expectedRevision==='number'&&Number.isInteger(v.expectedRevision)&&v.expectedRevision>0&&v.expectedRevision<2147483647)))throw new JobCompletionReviewError('invalid');
 const selected=v.mode;
 return transaction(pool,s,async db=>{
  await db.query('SELECT task_id FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR UPDATE',[s.companyId,TASK]);
  const {current,template}=await currentDefinition(db,s);
  if((current?.head.revision??null)!==v.expectedRevision||(current&&current.head.state!=='draft'&&current.head.state!=='paused'))throw new JobCompletionReviewError('conflict');
  if(selected==='automatic'&&automaticAvailable()!==true)throw new JobCompletionReviewError('forbidden');
  const store=createDefinitionStore(db);
  let head=current?.head??await store.create(s.companyId,s.actorUserId,template);
  if(!head)throw new JobCompletionReviewError('conflict');
  await role(db,s.companyId,head.ownerUserId);
  if((current?completionMode(current.definition):'manual')!==selected){
   head=await store.replace(s.companyId,s.actorUserId,head,completionDefinition(nextCompletionVersion(head.currentVersion),selected));
   if(!head)throw new JobCompletionReviewError('conflict');
  }
  return settingsView(s,head,selected==='manual');
 });
}
export async function getTenantJobCompletionReview(pool: TenantPool,s: JobCompletionScope) {
  if(typeof s.jobId!=='string'||!UUID.test(s.jobId))throw new JobCompletionReviewError('invalid');
  return transaction(pool,s,async db=>{
    const {current}=await currentDefinition(db,s);
    const review=await readJobCompletionOutcome(db,s.companyId,s.jobId);
    if(!review)throw new JobCompletionReviewError('not_found');
    const head=current?.head;
    const key=head?durableRunKey(identity(s,head.currentVersion,review.planKey)):null;
    const checkpoint=key?await createDurableClaims(db).get(s.companyId,key):null;
    return {...review,actorUserId:s.actorUserId,taskId:TASK,manualOnly:!current||completionMode(current.definition)==='manual',
      state:head?.state??'not_configured',revision:head?.revision??null,version:head?.currentVersion??null,
      runPhase:checkpoint?.phase??null};
  });
}
export async function changeTenantJobCompletionReview(pool: TenantPool,s: JobCompletionScope,change: JobCompletionChange,now=Date.now) {
  if(typeof s.jobId!=='string'||!UUID.test(s.jobId)||!change || typeof change!=='object' ||
      Object.getPrototypeOf(change)!==Object.prototype || Reflect.ownKeys(change).length!==4 ||
      !['action','expectedRevision','planKey','confirmed'].every(key=>Object.hasOwn(change,key)) ||
      change.confirmed!==true || !['run','pause'].includes(change.action) ||
      typeof change.planKey!=='string'||!HASH.test(change.planKey) || (change.expectedRevision!==null &&
      (!Number.isInteger(change.expectedRevision)||change.expectedRevision<1||change.expectedRevision>=2147483647)) ||
      (change.action==='pause'&&change.expectedRevision===null)) {
    throw new JobCompletionReviewError('invalid');
  }
  const head=await transaction(pool,s,async db=>{
    // Lock an existing head before taking domain locks, matching the effect path.
    await db.query('SELECT task_id FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR UPDATE',[s.companyId,TASK]);
    const {current,template}=await currentDefinition(db,s);
    let h=current?.head??null;
    if((h?.revision??null)!==change.expectedRevision)throw new JobCompletionReviewError('conflict');
    const review=await readJobCompletionOutcome(db,s.companyId,s.jobId);
    if(!review)throw new JobCompletionReviewError('not_found');
    if(review.planKey!==change.planKey)throw new JobCompletionReviewError('conflict');
    const definitions=createDefinitionStore(db);
    if(change.action==='pause'){
      if(!h||h.state!=='active')throw new JobCompletionReviewError('conflict');
      const paused=await definitions.move(s.companyId,TASK,h.revision,'paused');
      if(!paused)throw new JobCompletionReviewError('conflict');
      return paused;
    }
    if(!h)h=await definitions.create(s.companyId,s.actorUserId,template);
    if(!h)throw new JobCompletionReviewError('conflict');
    await role(db,s.companyId,h.ownerUserId);
    // A manual job request cannot resume a paused automatic task.
    if(h.state!=='active'&&current&&completionMode(current.definition)==='automatic')throw new JobCompletionReviewError('conflict');
    if(h.state==='draft'||h.state==='paused')h=await definitions.move(s.companyId,TASK,h.revision,'active');
    if(!h||h.state!=='active')throw new JobCompletionReviewError('conflict');
    return h;
  });
  if(change.action==='pause')return getTenantJobCompletionReview(pool,s);
  return runPreparedReview(pool,s,head,change.planKey,now);
}

/** Trusted internal dispatch, never activates or resumes a definition.
 * The caller must have explicit rollout authority; canonical data is read here.
 * Share the manual plan identity so the same effect cannot run twice. */
export async function dispatchTenantJobCompletionReview(pool:TenantPool,s:JobCompletionScope,
    authorize:()=>Promise<boolean>,now=Date.now) {
  if(typeof s.jobId!=='string'||!UUID.test(s.jobId)||typeof authorize!=='function')throw new JobCompletionReviewError('invalid');
  if(await authorize()!==true)throw new JobCompletionReviewError('forbidden');
  const prepared=await transaction(pool,s,async db=>{
    const {current}=await currentDefinition(db,s);
    if(!current||current.head.state!=='active'||completionMode(current.definition)!=='automatic')return null;
    await role(db,s.companyId,current.head.ownerUserId);
    const review=await readJobCompletionOutcome(db,s.companyId,s.jobId);
    if(!review)throw new JobCompletionReviewError('not_found');
    if(review.jobStatus!=='completed'||review.summaryState!=='verified')return null;
    if(!review.notices.some(n=>!n.staffTaskId)&&(!review.missingInvoice||review.missingInvoice.staffTaskId))return null;
    return {head:current.head,planKey:review.planKey};
  });
  if(!prepared)return null;
  return runPreparedReview(pool,s,prepared.head,prepared.planKey,now,authorize);
}

async function runPreparedReview(pool:TenantPool,s:JobCompletionScope,head:DefinitionHead,planKey:string,now:()=>number,
    authorize?:()=>Promise<boolean>) {
  const ports=createTenantRunnerPorts(pool,s.companyId);
  const runIdentity=identity(s,head.currentVersion,planKey);
  const runKey=durableRunKey(runIdentity);
  async function authorized<T>(request: ActionRequest | undefined,work:(db:SqlExecutor)=>Promise<T>) {
    if(authorize&&await authorize()!==true)throw new JobCompletionReviewError('forbidden');
    return transaction(pool,s,async db=>{
      const rows=(await db.query('SELECT current_version,owner_user_id,state,revision FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR SHARE',[s.companyId,TASK])).rows;
      const locked=rows[0];
      if(rows.length!==1||locked.current_version!==head.currentVersion||locked.owner_user_id!==head.ownerUserId||
         locked.state!=='active'||locked.revision!==head.revision)throw new JobCompletionReviewError('conflict');
      await role(db,s.companyId,head.ownerUserId);
      if(request){
        if(request.companyId!==s.companyId||request.taskId!==TASK||request.stepId!=='review'||request.action!==ACTION||
           request.runKey!==runKey||request.idempotencyKey!==runKey+'#review'||request.approved!==false||
           canonicalJson(request.input)!==canonicalJson({jobId:s.jobId,planKey:planKey}))throw new JobCompletionReviewError('conflict');
        const c=(await db.query('SELECT phase,next_step,task_id,task_version FROM public.smart_task_run_claims WHERE company_id=$1 AND run_key=$2 FOR SHARE',[s.companyId,runKey])).rows;
        if(c.length!==1||c[0].phase!=='executing'||c[0].next_step!==0||c[0].task_id!==TASK||c[0].task_version!==head.currentVersion)throw new JobCompletionReviewError('conflict');
      }
      return work(db);
    });
  }
  const result=await runDurableSmartTask(s.companyId,TASK,{kind:'manual',ref:runIdentity.ref,facts:{companyId:s.companyId,job:{id:s.jobId,planKey:planKey}}},{
    ...ports,now,
    async authorize(input){
      if(input.companyId!==s.companyId||input.taskId!==TASK||input.ownerUserId!==head.ownerUserId||(input.action!==undefined&&input.action!==ACTION))return false;
      return authorized(undefined,async()=>true);
    },
    actions:{async perform(request){
      return authorized(request,async db=>({ok:true as const,output:await ensureJobCompletionReviewEffects(db,s.companyId,s.actorUserId,s.jobId,planKey,runKey)}));
    }},
  });
  const checkpoint=await ports.claims.get(s.companyId,runKey);
  return {...await getTenantJobCompletionReview(pool,s),run:{key:runKey,outcome:result.receipt.outcome,phase:checkpoint?.phase??null,aiCalls:result.receipt.aiCalls}};
}
