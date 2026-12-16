import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {businessHandler} from '../../server/modules/business/business-http.mjs';
import {readCustomerCareAssessment} from '../../server/modules/business/customer-care-assessment.mjs';

const co='11111111-1111-4111-8111-111111111111', customer='22222222-2222-4222-8222-222222222222', jobId='33333333-3333-4333-8333-333333333333', visitId='44444444-4444-4444-8444-444444444444', invoiceId='55555555-5555-4555-8555-555555555555';
const now=new Date('2026-12-16T02:00:00Z'), done=new Date('2026-12-15T01:00:00Z');
const job={id:jobId,companyId:co,clientId:customer,status:'completed',completedAt:done,transactionTime:now};
const visit={id:visitId,companyId:co,workOrderId:jobId,status:'completed',completedAt:done,techNotes:'Private staff evidence'};
const invoice={id:invoiceId,companyId:co,clientId:customer,workOrderId:jobId,status:'partial',currency:'AUD',subtotalCents:10000,taxCents:1000,totalCents:11000,paidCents:5000,issuedAt:done,paidAt:null,assessedAt:now,ledgerCents:'5000',receiptCount:'1',invalidReceipt:false};

function world({jobs=[job],visits=[visit],signoffs=[],criteria=[],invoices=[invoice]}={}){
 const queries=[];
 const db={async query(sql,args){
  queries.push({sql,args});
  assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE)\b(?!\s*$)/i);
  if(sql.includes('FROM work_orders')){
   assert.deepEqual(args,[co,customer,jobId]);
   assert.match(sql,/company_id=\$1 AND client_id=\$2 AND id=\$3 FOR UPDATE/);
   return {rows:jobs};
  }
  assert.deepEqual(args,[co,jobId]);
  if(sql.includes('FROM visits WHERE'))return {rows:visits};
  if(sql.includes('FROM job_signoffs'))return {rows:signoffs};
  if(sql.includes('FROM visit_checklist_items'))return {rows:criteria};
  if(sql.includes('FROM public.service_invoices')){
   assert.match(sql,/r.company_id=i.company_id AND r.invoice_id=i.id/);
   assert.match(sql,/i.company_id=\$1 AND i.work_order_id=\$2/);
   return {rows:invoices};
  }
  assert.fail('Unknown query');
 }};
 return {queries,run:()=>readCustomerCareAssessment(db,co,customer,jobId)};
}
test('canonical job and payment facts form a read-only neutral review assessment',async()=>{
 const result=await world().run();
 assert.equal(result.contract,'customer-care-assessment.v1');
 assert.equal(result.completion,'verified');
 assert.equal(result.completionSummary.facts.completedVisits,1);
 assert.doesNotMatch(JSON.stringify(result),/Private staff evidence/);
 assert.equal(result.review.completionEligibility,'eligible_for_review_assessment');
 assert.equal(result.review.sendAuthorized,false);
 assert.equal(result.sendAuthorized,false);
 assert.deepEqual(result.invoices[0].financialFacts,{currency:'AUD',totalCents:11000,recordedPaidCents:5000,balanceCents:6000,recordedReceiptCount:1});
});
test('incomplete job, missing evidence and future completion cannot imply completed service',async()=>{
 for(const [options,state] of [[{jobs:[{...job,status:'in_progress',completedAt:null}]},'not_completed'],[{visits:[{...visit,techNotes:null}]},'unverified'],[{visits:[{...visit,status:'scheduled'}]},'unverified'],[{criteria:[{required:true,completed:false}]},'unverified'],[{jobs:[{...job,completedAt:new Date('2027-01-01Z')}]},'unverified']]){
  const result=await world(options).run();
  assert.equal(result.completion,state);
  assert.equal(result.completionSummary,null);
  assert.notEqual(result.review.completionEligibility,'eligible_for_review_assessment');
 }
});
test('ledger mismatches never produce amounts; completion eligibility is sentiment and payment independent',async()=>{
 for(const change of [{ledgerCents:'4999'},{receiptCount:'0'},{invalidReceipt:true},{status:'paid'},{paidCents:-1},{currency:'aud'}]){
  const result=await world({invoices:[{...invoice,...change}]}).run();
  assert.equal(result.financialEvidence,'needs_reconciliation');
  assert.equal(result.invoices[0].financialFacts,null);
  assert.equal(result.review.completionEligibility,'eligible_for_review_assessment');
  assert.equal(result.review.sendAuthorized,false);
 }
});
test('draft, void and missing invoices never imply a payment obligation',async()=>{
 for(const status of ['draft','void']){
  const result=await world({invoices:[{...invoice,status,paidCents:0,ledgerCents:'0',receiptCount:'0',issuedAt:null}]}).run();
  assert.equal(result.invoices[0].evidence,'not_payable');
  assert.equal(result.invoices[0].financialFacts,null);
 }
 assert.equal((await world({invoices:[]}).run()).financialEvidence,'unavailable');
});
test('zero-price settled invoice has no payment receipt and makes no positive transfer claim',async()=>{
 const result=await world({invoices:[{...invoice,status:'paid',subtotalCents:0,taxCents:0,totalCents:0,paidCents:0,ledgerCents:'0',receiptCount:'0',paidAt:done}]}).run();
 assert.equal(result.invoices[0].financialFacts.recordedReceiptCount,0);
 assert.equal(result.invoices[0].financialFacts.balanceCents,0);
});
test('foreign, duplicate and over-limit records fail closed; absent scoped job returns null',async()=>{
 const absent=world({jobs:[]});
 assert.equal(await absent.run(),null);
 assert.equal(absent.queries.length,1);
 for(const jobs of [[{...job,companyId:customer}],[{...job,clientId:co}],[job,job]])await assert.rejects(world({jobs}).run(),/Invalid customer job snapshot/);
 for(const invoices of [[{...invoice,clientId:co}],[{...invoice,companyId:customer}],[invoice,invoice]])await assert.rejects(world({invoices}).run(),/Invalid customer invoice snapshot/);
 await assert.rejects(world({invoices:Array(101).fill(invoice)}).run(),/Customer invoice evidence unavailable/);
});

test('application startup, authenticated endpoint and invoice workspace use the same care contract',()=>{
 const root=new URL('../../',import.meta.url);
 const routes=readFileSync(new URL('server/routes.ts',root),'utf8');
 const handler=readFileSync(new URL('server/routes/core/customer-care-routes.ts',root),'utf8');
 const ui=readFileSync(new URL('client/src/pages/BusinessInvoicesPage.tsx',root),'utf8');
 assert.match(routes,/registerCustomerCareRoutes\(app\)/);
 assert.match(handler,/businessHandler\(/);
 assert.match(handler,/withTenant\(pool,companyId,work\)/);
 assert.match(handler,/app\.get\('\/api\/desk\/clients\/:clientId\/jobs\/:jobId\/care-assessment',\s*authenticateToken/);
 assert.match(handler,/Cache-Control','no-store/);
 assert.match(ui,/<CustomerCareEvidence key=\{`\$\{i\.companyId\}:\$\{actorId\}:\$\{i\.clientId\}:\$\{i\.workOrderId\}`\} invoice=\{i\} actorId=\{actorId\}/);
 assert.match(ui,/expectedCompanyId:i\.companyId,expectedActorId:actorId/);
 assert.match(ui,/data\.jobId!==i\.workOrderId/);
 assert.match(ui,/data\.review\?\.sendAuthorized!==false/);
});
test('existing business authorization boundary denies absent/foreign roles before assessment',async()=>{
 let runs=0,tx=0;
 const invoke=async(user,role)=>{
  const handler=businessHandler({transact:async(scope,work)=>{tx++;assert.equal(scope,co);return work({query:async()=>({rows:[{role}]})});},parse:()=>({}),run:async()=>{runs++;return {sendAuthorized:false};}});
  const response={code:0,body:null,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await handler({user},response);
  return response;
 };
 assert.equal((await invoke(undefined,'owner')).code,401);
 assert.equal((await invoke({id:'actor',companyId:'bad'},'owner')).code,403);
 assert.equal(tx,0);
 assert.equal((await invoke({id:'actor',companyId:co},'member')).code,403);
 assert.equal((await invoke({id:'actor',companyId:co},null)).code,403);
 assert.equal(runs,0);
 assert.equal((await invoke({id:'actor',companyId:co},'owner')).code,200);
 assert.equal(runs,1);
});
