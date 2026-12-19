import {BusinessHttpError} from '../business-http.mjs';
import {requireIds,page,id,cleanText} from './validation.mjs';
export function conflict(){throw new BusinessHttpError(409,'Record changed or conflicts with an existing record. Reload and reconcile.');}
export function scopedRows(rows,companyId,max=101){
 if(!Array.isArray(rows)||rows.length>max)throw Error('Invalid procurement snapshot');
 const seen=new Set();
 for(const row of rows){if(!row||row.companyId!==companyId||!id(row.id)||seen.has(row.id))throw Error('Procurement scope mismatch');seen.add(row.id);}
 return rows;
}
export function resultPage(rows,companyId,input){
 const {limit,offset}=page(input);
 scopedRows(rows,companyId,limit+1);
 return {companyId,offset,limit,hasMore:rows.length>limit,rows:rows.slice(0,limit)};
}
export async function audit(client,companyId,actorId,action,recordId){
 requireIds(companyId,recordId);cleanText(actorId,255);
 await client.query('SELECT public.business_append_procurement_audit($1,$2,$3,$4)',[companyId,actorId,action,recordId]);
}
export async function one(client,sql,args,companyId){
 const rows=scopedRows((await client.query(sql,args)).rows,companyId,1);
 return rows[0]??null;
}
export function same(row,expected){return Object.entries(expected).every(([k,v])=>row[k]===v);}
