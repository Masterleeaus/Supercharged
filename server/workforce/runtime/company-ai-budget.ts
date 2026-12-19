/** #1089: owner-controlled company budget settings, backed by the existing ledger lock.
 * Actor identity must come from an authenticated, company-scoped server session.
 * No policy defaults, provider calls or activation in this module.
 */
import { withTenant, isCompanyId, type TenantPool, type TenantQueryClient } from '../../infrastructure/database/tenant-context.ts';
export type CompanyAiBudget = Readonly<{ companyMonthlyTokens?: number; companyMonthlyAudMicros?: number; revision: number }>;
export type BudgetChange = { companyMonthlyTokens: number | null; companyMonthlyAudMicros: number | null; expectedRevision: number | null };
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
function parseCap(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value) || !positive(Number(value))) throw Error('Invalid stored AI budget');
  return Number(value);
}
export function decodeCompanyAiBudget(row: Record<string,unknown>): CompanyAiBudget {
  const tokens=parseCap(row.monthly_tokens), micros=parseCap(row.monthly_aud_micros);
  if ((tokens===null && micros===null) || !positive(row.revision)) throw Error('Invalid stored AI budget');
  return Object.freeze({ ...(tokens===null?{}:{companyMonthlyTokens:tokens}), ...(micros===null?{}:{companyMonthlyAudMicros:micros}), revision:row.revision });
}
/** Called by the commercial resolver with the SAME locked tenant transaction.
 * Returns null for absent policy; exceptions must deny dispatch.
 */
export async function readCompanyAiBudget(client: TenantQueryClient, companyId: string): Promise<CompanyAiBudget|null> {
  if (!isCompanyId(companyId)) throw Error('Invalid AI budget scope');
  const { rows }=await client.query<Record<string,unknown>>(
    'SELECT company_id::text,monthly_tokens::text,monthly_aud_micros::text,revision FROM public.company_ai_monthly_budgets WHERE company_id=$1::uuid',[companyId]);
  if (rows.length===0) return null;
  if (rows.length!==1 || rows[0].company_id!==companyId.toLowerCase()) throw Error('Invalid AI budget scope');
  return decodeCompanyAiBudget(rows[0]);
}
function checkActor(actor: string): void {
  if(typeof actor!=='string'||! /^[A-Za-z0-9][A-Za-z0-9_.@:-]{0,254}$/.test(actor)) throw Error('Invalid AI budget actor');
}
export function createCompanyAiBudgetStore(pool: TenantPool) {
  return {
    async read(companyId:string,actor:string):Promise<CompanyAiBudget|null>{
      checkActor(actor);
      return withTenant(pool,companyId,async db=>{
        const {rows}=await db.query<{role:unknown}>('SELECT public.business_actor_role($1::uuid,$2) AS role',[companyId,actor]);
        if(rows.length!==1||rows[0].role!=='owner') throw Object.assign(Error('Owner required'),{code:'42501'});
        return readCompanyAiBudget(db,companyId);
      },{appRole:'desk_app'});
    },
    async set(companyId:string,actor:string,input:BudgetChange):Promise<CompanyAiBudget>{
      checkActor(actor);
      if(!input||Object.getPrototypeOf(input)!==Object.prototype||Reflect.ownKeys(input).length!==3||
        !Object.hasOwn(input,'companyMonthlyTokens')||!Object.hasOwn(input,'companyMonthlyAudMicros')||!Object.hasOwn(input,'expectedRevision'))
        throw Error('Invalid AI budget change');
      const {companyMonthlyTokens:tokens,companyMonthlyAudMicros:micros,expectedRevision:rev}=input;
      if((tokens===null&&micros===null)||(tokens!==null&&!positive(tokens))||(micros!==null&&!positive(micros))||
        (rev!==null&&(!positive(rev)||rev>=2147483647))) throw Error('Invalid AI budget change');
      return withTenant(pool,companyId,async db=>{
        const {rows}=await db.query<Record<string,unknown>>(
          'SELECT monthly_tokens::text,monthly_aud_micros::text,revision FROM public.set_company_ai_monthly_budget($1::uuid,$2,$3::bigint,$4::bigint,$5::integer)',
          [companyId,actor,tokens,micros,rev]);
        if(rows.length!==1) throw Error('Invalid AI budget response');
        return decodeCompanyAiBudget(rows[0]);
      },{appRole:'desk_app'});
    }
  };
}
