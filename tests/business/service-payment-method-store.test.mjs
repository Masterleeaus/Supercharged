import test from 'node:test';
import assert from 'node:assert/strict';
import { listServicePaymentMethods, replaceServicePaymentMethod, readServiceInvoicePaymentInstructions } from '../../server/modules/business/service-payment-method-store.mjs';

const company='11111111-1111-4111-8111-111111111111',invoice='22222222-2222-4222-8222-222222222222';
const settingId='33333333-3333-4333-8333-333333333333';
const setting=(patch={})=>({id:settingId,companyId:company,method:'payid',version:1,enabled:true,currency:'AUD',recipientName:'Example Cleaning Pty Ltd',
 payidValue:'accounts@example.test',bankBsb:null,bankAccountNumber:null,paymentTerms:'Use the invoice reference.',verifiedBy:'owner-a',verifiedAt:new Date('2026-12-18T00:00:00Z'),...patch});

test('owner settings read only current tenant versions and do not return duplicate methods',async()=>{
 const calls=[],client={async query(sql,params){calls.push({sql,params});return {rows:[setting()]};}};
 const result=await listServicePaymentMethods(client,company);
 assert.deepEqual(calls[0].params,[company]);
 assert.match(calls[0].sql,/service_payment_method_current/);
 assert.deepEqual(result.methods.map(x=>[x.method,x.version,x.enabled,x.verifiedBy]),[['payid',1,true,'owner-a']]);
 assert.equal(result.methods[0].verifiedAt,'2026-12-18T00:00:00.000Z');
 await assert.rejects(listServicePaymentMethods(client,'wrong'),/Invalid record identity/);
});

test('settings writes use the database owner gate and version receipt, with normalized bank digits',async()=>{
 const calls=[],bank=setting({method:'bank_transfer',bankBsb:'123456',bankAccountNumber:'12345678',payidValue:null});
 const client={async query(sql,params){calls.push({sql,params});if(sql.includes('business_store_service_payment_method'))return {rows:[{setting_id:settingId,setting_version:1,created:true}]};return {rows:[bank]};}};
 const result=await replaceServicePaymentMethod(client,company,'owner-a','bank_transfer',{enabled:true,currency:'AUD',recipientName:bank.recipientName,
  bankBsb:'123-456',bankAccountNumber:'12345678',paymentTerms:'Use invoice reference',confirmedRecipient:true});
 assert.equal(calls.length,2);
 assert.deepEqual(calls[0].params,[company,'owner-a','bank_transfer',true,'AUD',bank.recipientName,null,'123456','12345678','Use invoice reference',true]);
 assert.equal(result.version,1);assert.equal(result.created,true);assert.equal(result.bankBsb,'123456');
 assert.match(calls[0].sql,/business_store_service_payment_method/);
});

test('invalid recipient, method mix, bank details and missing owner confirmation fail before SQL',async()=>{
 const client={calls:[],async query(sql,params){this.calls.push({sql,params});throw Error('unexpected SQL');}};
 const base={enabled:true,currency:'AUD',recipientName:'Example Cleaning Pty Ltd',paymentTerms:'',confirmedRecipient:true};
 await assert.rejects(replaceServicePaymentMethod(client,company,'owner-a','payid',{...base,payidValue:'',bankBsb:'123456'}),/Valid PayID/);
 await assert.rejects(replaceServicePaymentMethod(client,company,'owner-a','bank_transfer',{...base,bankBsb:'abc',bankAccountNumber:'12345678'}),/Valid BSB/);
 await assert.rejects(replaceServicePaymentMethod(client,company,'owner-a','cash',{...base,bankBsb:'123456'}),/Cash settings/);
 await assert.rejects(replaceServicePaymentMethod(client,company,'owner-a','cash',{...base,confirmedRecipient:false}),/Owner confirmation/);
 await assert.rejects(replaceServicePaymentMethod(client,company,'owner-a','card',base),/Invalid payment settings/);
 assert.equal(client.calls.length,0);
});

test('invoice instructions read the captured version, never the latest current settings',async()=>{
 const rows=[{companyId:company,invoiceId:invoice,invoiceStatus:'sent',invoiceCurrency:'AUD',method:'payid',version:1,enabled:true,currency:'AUD',
  recipientName:'Example Cleaning Pty Ltd',payidValue:'old@example.test',bankBsb:null,bankAccountNumber:null,paymentTerms:'Use original reference.'}];
 const calls=[],client={async query(sql,params){calls.push({sql,params});return {rows};}};
 const result=await readServiceInvoicePaymentInstructions(client,company,invoice);
 assert.deepEqual(calls[0].params,[company,invoice]);
 assert.match(calls[0].sql,/service_invoice_payment_instructions/);
 assert.doesNotMatch(calls[0].sql,/service_payment_method_current/);
 assert.equal(result.evidence,'configured');
 assert.deepEqual(result.methods,[{method:'payid',version:1,currency:'AUD',recipientName:'Example Cleaning Pty Ltd',payidValue:'old@example.test',bankBsb:null,bankAccountNumber:null,paymentTerms:'Use original reference.'}]);
 assert.equal(JSON.stringify(result).includes('verifiedBy'),false);
});

test('unconfigured invoices remain explicit and foreign invoice identity is rejected',async()=>{
 const client={async query(sql){return {rows:[{companyId:company,invoiceId:invoice,invoiceStatus:'sent',invoiceCurrency:'AUD',method:null,version:null,
  enabled:null,currency:null,recipientName:null,payidValue:null,bankBsb:null,bankAccountNumber:null,paymentTerms:null}]};}};
 assert.deepEqual(await readServiceInvoicePaymentInstructions(client,company,invoice),{companyId:company,invoiceId:invoice,evidence:'not_configured',methods:[]});
 await assert.rejects(readServiceInvoicePaymentInstructions(client,'wrong',invoice),/Invalid record identity/);
});
