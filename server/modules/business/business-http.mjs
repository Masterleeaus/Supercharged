// Trusted HTTP boundary. Authentication middleware must populate req.user.
// Every operation and its audit receipt share the restricted transaction.
import {isUnchangedBusinessRow} from './business-mutation-result.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&UUID.test(v);
const conflicts=new Set([
 'Booking requires confirmed price, time and staff reconciliation','Booking quote requires reconciliation','Booking customer requires reconciliation','Booking price or quote link requires reconciliation','Booking job handoff requires reconciliation','Quote creation key conflict','Quote must be approved','Quote already expired','Invalid quote transition',
 'Quote requires verified totals and currency','Job closed','Visit cannot be assigned',
 'Active company membership required','Invalid visit transition','Staff assignment required',
 'Invalid job transition','Scheduled visit required','Active assigned visit required',
 'Cancel outstanding visits first','Finish all visits and complete at least one',
 'Completion evidence required','Required completion criteria outstanding',
 'Approved quote and linked job required','Completed matching job required',
 'Only draft invoices can be issued','Due date precedes issue date','Invoice is not overdue',
 'Recorded payments require reconciliation before voiding','Payment idempotency conflict',
 'Invoice is not payable','Payment exceeds remaining balance',
]);
export class BusinessHttpError extends Error {
 constructor(status,message){super(message);this.status=status;}
}
export function businessHandler({transact,parse,run,action=null,resource=null,shouldAudit=()=>true,log=()=>{}}){
 if(action&&!resource)throw Error('Audit resource required');
 return async(req,res)=>{
  const actor=req.user?.id, companyId=req.user?.companyId;
  if(typeof actor!=='string'||!actor||actor.length>255)return res.status(401).json({error:'Authentication required'});
  if(!validId(companyId))return res.status(403).json({error:'Company scope required'});
  try{
   const input=parse(req);
   const result=await transact(companyId,async client=>{
    const role=(await client.query('SELECT public.business_actor_role($1,$2) AS role',[companyId,actor])).rows[0]?.role;
    if(role!=='owner'&&role!=='admin')throw new BusinessHttpError(403,'Business administrator required');
    const data=await run(client,companyId,input);
    if(data==null)throw new BusinessHttpError(404,'Record not found');
    // Replay-aware routes explicitly distinguish a committed mutation from a successful no-op.
    if(action && !isUnchangedBusinessRow(data) && shouldAudit(data,input)){
     const id=resource(data,input);
     if(!validId(id))throw Error('Missing audit resource');
     await client.query('SELECT public.business_append_audit($1,$2,$3,$4)',[companyId,actor,action,id]);
    }
    return data;
   });
   return res.status(200).json({data:result});
  }catch(error){
   if(error instanceof BusinessHttpError)return res.status(error.status).json({error:error.message});
   if(error instanceof TypeError||error instanceof RangeError)return res.status(400).json({error:'Invalid business request'});
   if(conflicts.has(error?.message))return res.status(409).json({error:'Business record conflict'});
   if(['23503','23505','23514','40001','40P01'].includes(error?.code))return res.status(409).json({error:'Business record conflict'});
   if(error?.code==='42501')return res.status(403).json({error:'Business action denied'});
   log({name:error?.name??'Error',code:error?.code??null});
   return res.status(500).json({error:'Business operation failed'});
  }
 };
}
