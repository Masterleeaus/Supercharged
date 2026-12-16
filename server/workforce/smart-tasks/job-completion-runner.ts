/** #722 — native, manual-only Job Completion outcome. Uses the existing durable runner and stores. */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import { canonicalJson } from '../runtime/idempotency.ts';
import { createDefinitionStore } from './definition-store.ts';
import { createDurableClaims, durableRunKey } from './durable-claims.ts';
import { runDurableSmartTask } from './durable-runner.ts';
import { createTenantRunnerPorts } from './tenant-runner-ports.ts';
import { getTemplate } from './templates.ts';
import type { ActionRequest } from './runner.ts';
import { readJobCompletionOutcome, ensureJobCompletionReviewEffects } from '../../modules/business/job-completion-outcome.mjs';

const TASK = 'job-completion', ACTION = 'jobs.completion_review';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
export class JobCompletionReviewError extends Error {
  constructor(public readonly code: 'forbidden' | 'not_found' | 'conflict' | 'invalid') { super(code); }
}
export interface JobCompletionScope { companyId: string; actorUserId: string; jobId: string }
export type JobCompletionChange = { action: 'run' | 'pause'; expectedRevision: number | null; planKey: string; confirmed: true };
function validate(s: JobCompletionScope) {
  if (!UUID.test(s.companyId) || !UUID.test(s.jobId) || typeof s.actorUserId !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(s.actorUserId)) throw new JobCompletionReviewError('invalid');
}
async function role(db: SqlExecutor, co: string, actor: string) {
  const rows = (await db.query('SELECT public.business_actor_role($1,$2) AS role',[co,actor])).rows;
  if (rows.length !== 1 || !['owner','admin'].includes(String(rows[0].role))) throw new JobCompletionReviewError('forbidden');
}
function transaction<T>(pool: TenantPool, s: JobCompletionScope, work: (db: SqlExecutor)=>Promise<T>) {
  validate(s);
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
async function currentDefinition(db: SqlExecutor,s: JobCompletionScope) {
  const current=await createDefinitionStore(db).current(s.companyId,TASK);
  const template=getTemplate(TASK);
  if(!template || (current && canonicalJson(current.definition)!==canonicalJson(template))) throw new JobCompletionReviewError('conflict');
  return {current,template};
}
export async function getTenantJobCompletionReview(pool: TenantPool,s: JobCompletionScope) {
  return transaction(pool,s,async db=>{
    const {current}=await currentDefinition(db,s);
    const review=await readJobCompletionOutcome(db,s.companyId,s.jobId);
    if(!review)throw new JobCompletionReviewError('not_found');
    const head=current?.head;
    const key=head?durableRunKey(identity(s,head.currentVersion,review.planKey)):null;
    const checkpoint=key?await createDurableClaims(db).get(s.companyId,key):null;
    return {...review,actorUserId:s.actorUserId,taskId:TASK,manualOnly:true as const,
      state:head?.state??'not_configured',revision:head?.revision??null,version:head?.currentVersion??null,
      runPhase:checkpoint?.phase??null};
  });
}
export async function changeTenantJobCompletionReview(pool: TenantPool,s: JobCompletionScope,change: JobCompletionChange,now=Date.now) {
  if(!change || change.confirmed!==true || !['run','pause'].includes(change.action) ||
      !HASH.test(change.planKey) || (change.expectedRevision!==null &&
      (!Number.isInteger(change.expectedRevision)||change.expectedRevision<1||change.expectedRevision>=2147483647))) {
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
    if(h.state==='draft'||h.state==='paused')h=await definitions.move(s.companyId,TASK,h.revision,'active');
    if(!h||h.state!=='active')throw new JobCompletionReviewError('conflict');
    return h;
  });
  if(change.action==='pause')return getTenantJobCompletionReview(pool,s);
  const ports=createTenantRunnerPorts(pool,s.companyId);
  const runIdentity=identity(s,head.currentVersion,change.planKey);
  const runKey=durableRunKey(runIdentity);
  async function authorized<T>(request: ActionRequest | undefined,work:(db:SqlExecutor)=>Promise<T>) {
    return transaction(pool,s,async db=>{
      const rows=(await db.query('SELECT current_version,owner_user_id,state,revision FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR SHARE',[s.companyId,TASK])).rows;
      const locked=rows[0];
      if(rows.length!==1||locked.current_version!==head.currentVersion||locked.owner_user_id!==head.ownerUserId||
         locked.state!=='active'||locked.revision!==head.revision)throw new JobCompletionReviewError('conflict');
      await role(db,s.companyId,head.ownerUserId);
      if(request){
        if(request.companyId!==s.companyId||request.taskId!==TASK||request.stepId!=='review'||request.action!==ACTION||
           request.runKey!==runKey||request.idempotencyKey!==runKey+'#review'||request.approved!==false||
           canonicalJson(request.input)!==canonicalJson({jobId:s.jobId,planKey:change.planKey}))throw new JobCompletionReviewError('conflict');
        const c=(await db.query('SELECT phase,next_step,task_id,task_version FROM public.smart_task_run_claims WHERE company_id=$1 AND run_key=$2 FOR SHARE',[s.companyId,runKey])).rows;
        if(c.length!==1||c[0].phase!=='executing'||c[0].next_step!==0||c[0].task_id!==TASK||c[0].task_version!==head.currentVersion)throw new JobCompletionReviewError('conflict');
      }
      return work(db);
    });
  }
  const result=await runDurableSmartTask(s.companyId,TASK,{kind:'manual',ref:runIdentity.ref,facts:{companyId:s.companyId,job:{id:s.jobId,planKey:change.planKey}}},{
    ...ports,now,
    async authorize(input){
      if(input.companyId!==s.companyId||input.taskId!==TASK||input.ownerUserId!==head.ownerUserId||(input.action!==undefined&&input.action!==ACTION))return false;
      return authorized(undefined,async()=>true);
    },
    actions:{async perform(request){
      return authorized(request,async db=>({ok:true as const,output:await ensureJobCompletionReviewEffects(db,s.companyId,s.actorUserId,s.jobId,change.planKey,runKey)}));
    }},
  });
  const checkpoint=await ports.claims.get(s.companyId,runKey);
  return {...await getTenantJobCompletionReview(pool,s),run:{key:runKey,outcome:result.receipt.outcome,phase:checkpoint?.phase??null,aiCalls:result.receipt.aiCalls}};
}
