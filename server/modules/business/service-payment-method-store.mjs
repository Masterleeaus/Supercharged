// Owner-managed, tenant-scoped Australian payment instructions. The database
// function owns role verification, immutable version creation and its audit row.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const METHODS=new Set(['cash','payid','bank_transfer']);
const uuid=(...values)=>{if(values.some(v=>typeof v!=='string'||!UUID.test(v)))throw TypeError('Invalid record identity');};
const settingsColumns=`v.id,v.company_id AS "companyId",v.method,v.version,v.enabled,v.currency,
 v.recipient_name AS "recipientName",v.payid_value AS "payidValue",v.bank_bsb AS "bankBsb",
 v.bank_account_number AS "bankAccountNumber",v.payment_terms AS "paymentTerms",
 v.verified_by AS "verifiedBy",v.verified_at AS "verifiedAt"`;
function hasControlCharacters(value){
 for(let i=0;i<value.length;i++){
  const code=value.charCodeAt(i);
  if(code<32||code===127)return true;
 }
 return false;
}
function clean(value,name,max){
 if(typeof value!=='string')throw TypeError(`Invalid ${name}`);
 const result=value.trim();
 if(result.length>max||hasControlCharacters(result))throw TypeError(`Invalid ${name}`);
 return result;
}
function optional(value,name,max){
 if(value===undefined||value===null||value==='')return null;
 const result=clean(value,name,max);return result||null;
}
function normalize(method,input){
 if(!METHODS.has(method)||!input||typeof input!=='object'||typeof input.enabled!=='boolean'||input.currency!=='AUD')throw TypeError('Invalid payment settings');
 const recipientName=clean(input.recipientName??'','recipient name',200);
 const paymentTerms=clean(input.paymentTerms??'','payment terms',2000);
 const payidValue=optional(input.payidValue,'PayID',254);
 let bankBsb=optional(input.bankBsb,'BSB',7), bankAccountNumber=optional(input.bankAccountNumber,'account number',10);
 if(method==='cash'){
  if(payidValue||bankBsb||bankAccountNumber)throw TypeError('Cash settings cannot contain bank details');
 }else if(method==='payid'){
  if(bankBsb||bankAccountNumber||input.enabled&&!payidValue)throw TypeError('Valid PayID details required');
 }else{
  if(payidValue)throw TypeError('Bank transfer settings cannot contain PayID details');
  if(bankBsb){bankBsb=bankBsb.replace('-','');if(!/^\d{6}$/.test(bankBsb))throw TypeError('Valid BSB required');}
  if(bankAccountNumber&&!/^\d{6,10}$/.test(bankAccountNumber))throw TypeError('Valid account number required');
  if(input.enabled&&(!bankBsb||!bankAccountNumber))throw TypeError('Bank details required');
 }
 if(input.enabled&&!recipientName)throw TypeError('Expected recipient required');
 if(typeof input.confirmedRecipient!=='boolean'||input.enabled&&!input.confirmedRecipient)throw TypeError('Owner confirmation required');
 return {enabled:input.enabled,currency:'AUD',recipientName,payidValue,bankBsb,bankAccountNumber,paymentTerms,confirmedRecipient:input.confirmedRecipient};
}
function mapSetting(row,companyId,method){
 if(!row||row.companyId!==companyId||row.method!==method||!UUID.test(row.id)||!Number.isSafeInteger(row.version)||row.version<1||
  typeof row.enabled!=='boolean'||row.currency!=='AUD'||typeof row.recipientName!=='string'||typeof row.paymentTerms!=='string'||
  typeof row.verifiedBy!=='string'||!row.verifiedBy||!(row.verifiedAt instanceof Date)||!Number.isFinite(row.verifiedAt.getTime()))
  throw Error('Invalid payment setting snapshot');
 if(row.enabled&&(!row.recipientName.trim()||method==='payid'&&typeof row.payidValue!=='string'||method==='bank_transfer'&&(!/^\d{6}$/.test(row.bankBsb)||!/^\d{6,10}$/.test(row.bankAccountNumber))))
  throw Error('Invalid active payment setting');
 return Object.freeze({id:row.id,companyId:row.companyId,method:row.method,version:row.version,enabled:row.enabled,currency:row.currency,
  recipientName:row.recipientName,payidValue:row.payidValue??null,bankBsb:row.bankBsb??null,bankAccountNumber:row.bankAccountNumber??null,
  paymentTerms:row.paymentTerms,verifiedBy:row.verifiedBy,verifiedAt:row.verifiedAt.toISOString()});
}
export async function listServicePaymentMethods(client,companyId){
 uuid(companyId);
 const rows=(await client.query(`SELECT ${settingsColumns}
  FROM public.service_payment_method_current c
  JOIN public.service_payment_method_versions v USING(company_id,method,version)
  WHERE c.company_id=$1 ORDER BY c.method`,[companyId])).rows;
 if(!Array.isArray(rows)||rows.length>3)throw Error('Payment settings unavailable');
 const seen=new Set();
 const methods=rows.map(row=>{if(seen.has(row.method)||!METHODS.has(row.method))throw Error('Invalid payment setting list');seen.add(row.method);return mapSetting(row,companyId,row.method);});
 return Object.freeze({companyId,methods:Object.freeze(methods)});
}
export async function replaceServicePaymentMethod(client,companyId,actorId,method,input){
 uuid(companyId);if(typeof actorId!=='string'||actorId.length<1||actorId.length>255)throw TypeError('Invalid actor identity');
 const config=normalize(method,input);
 const result=(await client.query(`SELECT * FROM public.business_store_service_payment_method(
  $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[companyId,actorId,method,config.enabled,config.currency,config.recipientName,
  config.payidValue,config.bankBsb,config.bankAccountNumber,config.paymentTerms,config.confirmedRecipient])).rows[0];
 if(!result||!UUID.test(result.setting_id)||!Number.isSafeInteger(result.setting_version)||result.setting_version<1||typeof result.created!=='boolean')throw Error('Payment settings were not saved');
 const row=(await client.query(`SELECT ${settingsColumns} FROM public.service_payment_method_versions v
  WHERE v.company_id=$1 AND v.method=$2 AND v.version=$3`,[companyId,method,result.setting_version])).rows[0];
 return Object.freeze({...mapSetting(row,companyId,method),created:result.created});
}
/** Read customer-facing instructions only from the invoice's immutable issue-time snapshot. */
export async function readServiceInvoicePaymentInstructions(client,companyId,invoiceId){
 uuid(companyId,invoiceId);
 const rows=(await client.query(`SELECT i.id AS "invoiceId",i.company_id AS "companyId",i.status AS "invoiceStatus",i.currency AS "invoiceCurrency",
   s.method,s.version,v.enabled,v.currency,v.recipient_name AS "recipientName",v.payid_value AS "payidValue",
   v.bank_bsb AS "bankBsb",v.bank_account_number AS "bankAccountNumber",v.payment_terms AS "paymentTerms"
  FROM public.service_invoices i
  LEFT JOIN public.service_invoice_payment_instructions s ON s.company_id=i.company_id AND s.invoice_id=i.id
  LEFT JOIN public.service_payment_method_versions v ON v.company_id=s.company_id AND v.method=s.method AND v.version=s.version
  WHERE i.company_id=$1 AND i.id=$2 ORDER BY s.method`,[companyId,invoiceId])).rows;
 if(!Array.isArray(rows)||rows.length===0)return null;
 const head=rows[0];
 if(head.companyId!==companyId||head.invoiceId!==invoiceId)throw Error('Invalid invoice instruction scope');
 const methods=[],seen=new Set();
 for(const row of rows){
  if(row.method==null)continue;
  if(!METHODS.has(row.method)||seen.has(row.method)||row.enabled!==true||row.currency!==head.invoiceCurrency||
   !Number.isSafeInteger(row.version)||row.version<1||typeof row.recipientName!=='string'||!row.recipientName.trim()||typeof row.paymentTerms!=='string')
   throw Error('Invalid invoice payment instructions');
  seen.add(row.method);
  if(row.method==='cash'&&(row.payidValue!=null||row.bankBsb!=null||row.bankAccountNumber!=null))throw Error('Invalid cash instructions');
  if(row.method==='payid'&&(typeof row.payidValue!=='string'||!row.payidValue.trim()||row.bankBsb!=null||row.bankAccountNumber!=null))throw Error('Invalid PayID instructions');
  if(row.method==='bank_transfer'&&(row.payidValue!=null||!/^\d{6}$/.test(row.bankBsb)||!/^\d{6,10}$/.test(row.bankAccountNumber)))throw Error('Invalid bank transfer instructions');
  methods.push(Object.freeze({method:row.method,version:row.version,currency:row.currency,recipientName:row.recipientName,
   payidValue:row.payidValue??null,bankBsb:row.bankBsb??null,bankAccountNumber:row.bankAccountNumber??null,paymentTerms:row.paymentTerms}));
 }
 const evidence=head.invoiceStatus==='draft'?'not_issued':head.invoiceStatus==='void'?'not_payable':head.invoiceStatus==='paid'?'paid':methods.length?'configured':'not_configured';
 return Object.freeze({companyId,invoiceId,evidence,methods:Object.freeze(evidence==='configured'?methods:[])});
}
