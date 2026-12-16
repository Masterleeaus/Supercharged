// Native Workforce competency lifecycle: human-reviewed evidence, not inferred
// proficiency or a second staff identity. Caller holds the canonical tenant transaction.
import {BusinessHttpError} from '../../../modules/business/business-http.mjs';
import {unchangedBusinessRow} from '../../../modules/business/business-mutation-result.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const skillPattern=/^[a-z][a-z0-9_-]{0,63}$/;
const validId=v=>typeof v==='string'&&UUID.test(v);
const validSkill=v=>typeof v==='string'&&skillPattern.test(v);
const validActor=v=>typeof v==='string'&&v.length>=1&&v.length<=255;
const validDate=v=>v instanceof Date&&Number.isFinite(v.getTime());
const version=v=>Number.isSafeInteger(v)&&v>=0&&v<2147483647;
function ids(...v){if(!v.every(validId))throw TypeError('Invalid competency scope');}
const conflict=message=>{throw new BusinessHttpError(409,message);};
const reqColumns='skill_code AS "skillCode",required,version';
const credentialColumns='id,company_id AS "companyId",staff_user_id AS "staffUserId",skill_code AS "skillCode",evidence_ref AS "evidenceRef",verified_by AS "verifiedBy",verified_at AS "verifiedAt",expires_at AS "expiresAt",revoked_at AS "revokedAt",revoked_by AS "revokedBy",CASE WHEN revoked_at IS NOT NULL THEN \'revoked\' WHEN expires_at<=clock_timestamp() THEN \'expired\' ELSE \'verified\' END AS state';
async function job(c,co,j,lock=false){return (await c.query('SELECT id,status FROM work_orders WHERE company_id=$1 AND id=$2'+(lock?' FOR UPDATE':''),[co,j])).rows[0]??null;}
export async function readJobRequirements(c,co,j){
 ids(co,j);const parent=await job(c,co,j);if(!parent)return null;
 const rows=(await c.query('SELECT '+reqColumns+' FROM workforce_job_requirements WHERE company_id=$1 AND work_order_id=$2 ORDER BY skill_code LIMIT 65',[co,j])).rows;
 if(rows.length>64)throw Error('Requirement inventory exceeds limit');
 return {companyId:co,jobId:j,jobStatus:parent.status,rows};
}
export async function setJobRequirement(c,co,j,input){
 ids(co,j);
 if(!validSkill(input?.skillCode)||typeof input.required!=='boolean'||!version(input.expectedVersion)||(!input.required&&input.expectedVersion===0))throw TypeError('Invalid job requirement');
 const parent=await job(c,co,j,true);if(!parent)return null;
 if(parent.status!=='draft')return conflict('Configure competency requirements before scheduling the job.');
 const assigned=(await c.query("SELECT EXISTS(SELECT 1 FROM visits WHERE company_id=$1 AND work_order_id=$2 AND assigned_user_id IS NOT NULL AND status NOT IN ('completed','cancelled')) AS assigned",[co,j])).rows[0]?.assigned;
 if(assigned!==false)return conflict('Remove outstanding assignments before changing requirements.');
 const values=[co,j,input.skillCode,input.required,input.expectedVersion];
 const existing=(await c.query('SELECT '+reqColumns+' FROM workforce_job_requirements WHERE company_id=$1 AND work_order_id=$2 AND skill_code=$3',[co,j,input.skillCode])).rows[0];
 if(existing?.version!==input.expectedVersion&&!(input.expectedVersion===0&&!existing))return conflict('Requirement changed. Reload before saving.');
 if(existing?.required===input.required)return unchangedBusinessRow({companyId:co,jobId:j,...existing});
 if(!existing){
  const n=(await c.query('SELECT count(*)::int AS count FROM workforce_job_requirements WHERE company_id=$1 AND work_order_id=$2',[co,j])).rows[0]?.count;
  if(!Number.isInteger(n)||n>=64)return conflict('Job requirement inventory is full.');
 }
 const sql=input.expectedVersion===0?'INSERT INTO workforce_job_requirements(company_id,work_order_id,skill_code,required,version) SELECT $1::uuid,$2::uuid,$3::text,$4::boolean,1 WHERE $5::integer=0 ON CONFLICT DO NOTHING RETURNING '+reqColumns:
 'UPDATE workforce_job_requirements SET required=$4,version=version+1,updated_at=now() WHERE company_id=$1 AND work_order_id=$2 AND skill_code=$3 AND version=$5 RETURNING '+reqColumns;
 const rows=(await c.query(sql,values)).rows;
 if(rows.length!==1)return conflict('Requirement changed. Reload before saving.');
 return {companyId:co,jobId:j,...rows[0]};
}
export async function readStaffCredentials(c,co,staff,offset=0){
 ids(co,staff);if(!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%100!==0)throw TypeError('Invalid credential page');
 const rows=(await c.query('SELECT '+credentialColumns+' FROM workforce_staff_credentials WHERE company_id=$1 AND staff_user_id=$2 ORDER BY verified_at DESC,id LIMIT 100 OFFSET $3',[co,staff,offset])).rows;
 return {companyId:co,staffUserId:staff,offset,rows};
}
async function credential(c,co,id,lock=false){return (await c.query('SELECT '+credentialColumns+' FROM workforce_staff_credentials WHERE company_id=$1 AND id=$2'+(lock?' FOR UPDATE':''),[co,id])).rows[0]??null;}
function matches(row,staff,input,actor){
 return row.staffUserId===staff&&row.skillCode===input.skillCode&&row.evidenceRef===input.evidenceRef&&row.verifiedBy===actor&&new Date(row.expiresAt).getTime()===input.expiresAt.getTime();
}
export async function issueStaffCredential(c,co,staff,input,actor){
 ids(co,staff,input?.id);
 if(!validActor(actor)||actor===staff||!validSkill(input.skillCode)||typeof input.evidenceRef!=='string'||input.evidenceRef!==input.evidenceRef.trim()||!input.evidenceRef||input.evidenceRef.length>200||!validDate(input.expiresAt)||input.attested!==true)throw TypeError('Independent human verification and evidence reference required');
 const prior=await credential(c,co,input.id);
 if(prior){if(!matches(prior,staff,input,actor))return conflict('Credential request identity conflicts with recorded evidence.');return unchangedBusinessRow(prior);}
 const active=(await c.query('SELECT public.business_staff_is_active($1,$2) AS active',[co,staff])).rows[0]?.active;
 if(active!==true)return conflict('Current staff membership required.');
 const result=await c.query('INSERT INTO workforce_staff_credentials(id,company_id,staff_user_id,skill_code,evidence_ref,verified_by,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING RETURNING '+credentialColumns,[input.id,co,staff,input.skillCode,input.evidenceRef,actor,input.expiresAt]);
 if(result.rows.length===1)return result.rows[0];
 const recorded=await credential(c,co,input.id);
 if(!recorded||!matches(recorded,staff,input,actor))return conflict('Credential request identity conflicts with recorded evidence.');
 return unchangedBusinessRow(recorded);
}
export async function revokeStaffCredential(c,co,staff,id,actor){
 ids(co,staff,id);if(!validActor(actor))throw TypeError('Invalid actor');
 const prior=await credential(c,co,id,true);if(!prior||prior.staffUserId!==staff)return null;
 if(prior.revokedAt!==null)return unchangedBusinessRow(prior);
 const result=await c.query('UPDATE workforce_staff_credentials SET revoked_at=now(),revoked_by=$4 WHERE company_id=$1 AND staff_user_id=$2 AND id=$3 AND revoked_at IS NULL RETURNING '+credentialColumns,[co,staff,id,actor]);
 if(result.rows.length!==1)return conflict('Credential changed. Reload.');
 return result.rows[0];
}
