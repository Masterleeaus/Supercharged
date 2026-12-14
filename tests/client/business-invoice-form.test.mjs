import test from "node:test";
import assert from "node:assert/strict";
import { readPaymentJournal, persistPaymentJournal, clearPaymentJournal, executePaymentAttempt, requireFreshPaymentInvoice, invoiceListPath, invoiceDetailPath, verifiedInvoice, invoiceExport, invoicePath, quoteInvoicePath, invoiceCandidates, duePayload, invoiceBalance, invoiceActions, canRecordPayment, paymentPayload, pendingPayment, paymentStorageKey, paymentReceipt } from "../../client/src/lib/business-invoice-form.ts";
const co="10000000-0000-4000-8000-000000000001", id="10000000-0000-4000-8000-000000000002", q="10000000-0000-4000-8000-000000000003", job="10000000-0000-4000-8000-000000000004", customer="10000000-0000-4000-8000-000000000005";
const invoice={id,companyId:co,quoteId:q,workOrderId:job,clientId:customer,status:"sent",currency:"AUD",subtotalCents:10000,taxCents:1000,totalCents:11000,paidCents:0,dueAt:null,issuedAt:null,paidAt:null};
test("invoice routes reject arbitrary path segments",()=>{assert.equal(invoicePath(id,"payments"),"/api/desk/business/invoices/"+id+"/payments");assert.equal(quoteInvoicePath(q),"/api/desk/business/quotes/"+q+"/invoice");assert.throws(()=>invoicePath("../x","status"));});
test("only matching approved completed work can create an invoice",()=>{const quotes=[{id:q,companyId:co,status:"approved",workOrderId:job,clientId:customer,currency:"AUD",totalCents:11000}],jobs=[{id:job,companyId:co,status:"completed",clientId:customer,currency:"AUD",totalCents:11000}];assert.equal(invoiceCandidates(quotes,jobs,[],co).length,1);assert.equal(invoiceCandidates(quotes,jobs,[invoice],co).length,0);assert.equal(invoiceCandidates(quotes,[{...jobs[0],status:"draft"}],[],co).length,0);assert.throws(()=>invoiceCandidates(quotes,[{...jobs[0],companyId:id}],[],co));});
test("due date must be valid and future",()=>{assert.deepEqual(duePayload(""),{dueAt:null});assert.throws(()=>duePayload("bad",0));assert.throws(()=>duePayload("2025-01-01T00:00:00Z",Date.parse("2026-01-01")));assert.equal(duePayload("2027-01-01T00:00:00Z",0).dueAt,"2027-01-01T00:00:00.000Z");});
test("invoice lifecycle hints refuse paid or invalid balances",()=>{assert.equal(invoiceBalance(invoice),11000);assert.deepEqual(invoiceActions({...invoice,status:"draft"},0),["issue","void"]);assert.deepEqual(invoiceActions({...invoice,status:"paid",paidCents:11000},0),[]);assert.deepEqual(invoiceActions({...invoice,dueAt:"2025-01-01"},Date.parse("2026-01-01")),["mark_overdue","void"]);assert.throws(()=>invoiceBalance({...invoice,paidCents:12000}));assert.equal(canRecordPayment({...invoice,status:"void"}),false);assert.throws(()=>invoiceBalance({...invoice,status:"partial",paidCents:0}));});
test("payments use integer cents, strict method, remaining balance and immutable key",()=>{const p=paymentPayload(invoice,"12.34","payid","retry_1");assert.deepEqual(p,{amountCents:1234,currency:"AUD",method:"payid",idempotencyKey:"retry_1"});assert.ok(Object.isFrozen(p));for(const amount of ["0","-1","1e2","1.234","110.01"])assert.throws(()=>paymentPayload(invoice,amount,"cash","a"));assert.throws(()=>paymentPayload(invoice,"1","unknown","a"));});
test("uncertain payment preserves exact retry even if invoice balance changes",()=>{const p=paymentPayload(invoice,"110","cash","same-key");assert.deepEqual(pendingPayment(JSON.stringify(p),"AUD"),p);assert.throws(()=>pendingPayment(JSON.stringify(p),"USD"));assert.throws(()=>pendingPayment("{}", "AUD"));assert.notEqual(paymentStorageKey(co,id),paymentStorageKey(id,id));});
test("receipt confirms creation or exact replay, not a foreign invoice",()=>{assert.equal(paymentReceipt({created:false,paymentId:q},invoice),q);assert.equal(paymentReceipt({created:true,paymentId:q,invoice:{...invoice,status:"paid",paidCents:11000}},invoice),q);assert.throws(()=>paymentReceipt({created:true,paymentId:q},invoice));assert.throws(()=>paymentReceipt({created:true,paymentId:q,invoice:{...invoice,companyId:id}},invoice));});

test("bounded invoice pages and exact reference retrieval",()=>{
 assert.equal(invoiceListPath(100),"/api/desk/business/invoices?limit=50&offset=100");
 for(const offset of [-1,100001,1.5,NaN])assert.throws(()=>invoiceListPath(offset));
 assert.equal(invoiceDetailPath(id),"/api/desk/business/invoices/"+id);
 assert.throws(()=>invoiceDetailPath("../status"));
 assert.equal(verifiedInvoice(invoice,co,id),invoice);
 assert.throws(()=>verifiedInvoice(invoice,job,id));
 assert.throws(()=>verifiedInvoice(invoice,co,q));
});
test("printable invoice export uses verified customer and integer server totals",()=>{
 const client={id:customer,companyId:co,name:"Example Customer"};
 const result=invoiceExport(invoice,client,new Date("2027-01-01T00:00:00Z"));
 assert.match(result,/Customer: Example Customer/);
 assert.match(result,/Total: AUD 110\.00/);
 assert.match(result,/Outstanding: AUD 110\.00/);
 assert.match(result,/Not proof of delivery/);
 assert.match(invoiceExport({...invoice,status:"draft"},client),/^DRAFT SERVICE INVOICE/);
 assert.match(invoiceExport({...invoice,status:"void"},client),/Outstanding: Not payable/);
 assert.throws(()=>invoiceExport(invoice,{...client,companyId:job}));
 assert.throws(()=>invoiceExport(invoice,{...client,id:job}));
 assert.throws(()=>invoiceExport({...invoice,totalCents:1},client));
});

const memoryStore=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};};
test("legacy retry migrates without changing its identity and survives a new session",()=>{
 const durable=memoryStore(),legacy=memoryStore(),p=paymentPayload(invoice,"10","cash","legacy-key"),key=paymentStorageKey(co,id);
 legacy.setItem(key,JSON.stringify(p));assert.deepEqual(readPaymentJournal(invoice,durable,legacy),p);
 persistPaymentJournal(invoice,p,durable,legacy);assert.equal(legacy.getItem(key),null);
 assert.deepEqual(readPaymentJournal(invoice,durable,memoryStore()),p);
 const conflicting=paymentPayload(invoice,"20","cash","other-key");
 assert.throws(()=>persistPaymentJournal(invoice,conflicting,durable,legacy));
 legacy.setItem(key,JSON.stringify(conflicting));assert.throws(()=>readPaymentJournal(invoice,durable,legacy));
 legacy.removeItem(key);assert.throws(()=>clearPaymentJournal(invoice,conflicting,durable,legacy));
 assert.deepEqual(readPaymentJournal(invoice,durable,legacy),p);
});
test("lost response preserves the exact key; explicit retry clears only after receipt",async()=>{
 const durable=memoryStore(),legacy=memoryStore(),p=paymentPayload(invoice,"10","payid","stable-key");
 let creates=0,sends=0;
 const create=async()=>{creates++;return p;};
 await assert.rejects(executePaymentAttempt(invoice,null,durable,legacy,create,async sent=>{sends++;assert.deepEqual(sent,p);throw Error("lost response");}),/lost response/);
 const reopened=memoryStore();assert.deepEqual(readPaymentJournal(invoice,durable,reopened),p);
 await assert.rejects(executePaymentAttempt(invoice,null,durable,reopened,create,async()=>{sends++;return q;}),/Another payment/);
 assert.equal(await executePaymentAttempt(invoice,p,durable,reopened,create,async sent=>{sends++;assert.deepEqual(sent,p);return q;}),q);
 assert.equal(readPaymentJournal(invoice,durable,reopened),null);
 await assert.rejects(executePaymentAttempt(invoice,p,durable,reopened,create,async()=>{sends++;return q;}),/changed in another tab/);
 assert.equal(creates,1);assert.equal(sends,2);
});
test("storage errors refuse writes and stale balances require refreshed user review",async()=>{
 const durable=memoryStore(),legacy=memoryStore(),p=paymentPayload(invoice,"10","cash","stable-key");
 durable.setItem=()=>{throw Error("storage disabled");};let sends=0;
 await assert.rejects(executePaymentAttempt(invoice,null,durable,legacy,async()=>p,async()=>{sends++;return q;}),/storage disabled/);
 assert.equal(sends,0);
 assert.equal(requireFreshPaymentInvoice(invoice,invoice),invoice);
 assert.throws(()=>requireFreshPaymentInvoice(invoice,{...invoice,status:"partial",paidCents:1000}),/Invoice changed/);
 assert.throws(()=>requireFreshPaymentInvoice(invoice,{...invoice,companyId:job}));
});
