import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bookingToPaymentView} from '../../client/src/lib/booking-to-payment-view.ts';
const scope={companyId:'company',clientId:'customer',jobId:'job',jobStatus:'completed'};
const row={...scope,contract:'customer-care-assessment.v1',completion:'verified',assessedAt:'2026-12-19T06:00:00Z',sendAuthorized:false};
const p={stage:'payment_recorded',nextAction:'review_reconciliation',reconciliation:'not_established',authorityGranted:false,executionPermitted:false};
test('validated recorded payment is not presented as settlement',()=>{
 const result=bookingToPaymentView({...row,bookingToPayment:p},scope);
 assert.equal(result.label,'Payment recorded');assert.equal(result.next,'Review independent reconciliation');
 assert.equal(Object.isFrozen(result),true);
});
test('older server gracefully omits additive projection',()=>assert.equal(bookingToPaymentView(row,scope),null));
for(const [name,change] of Object.entries({foreign:{companyId:'foreign'},wrongJob:{jobId:'other'},wrongCustomer:{clientId:'other'},staleJob:{jobStatus:'scheduled'},send:{sendAuthorized:true},badDate:{assessedAt:'invalid'},unverified:{completion:'unverified'}})){
 test('reject '+name,()=>assert.throws(()=>bookingToPaymentView({...row,...change,bookingToPayment:p},scope),/evidence unavailable/));
}
for(const [name,change] of Object.entries({unknown:{stage:'unknown'},inherited:{stage:'toString'},action:{nextAction:'send_money'},grant:{authorityGranted:true},execute:{executionPermitted:true},settlement:{reconciliation:'verified'}})){
 test('reject projection '+name,()=>assert.throws(()=>bookingToPaymentView({...row,bookingToPayment:{...p,...change}},scope),/evidence unavailable/));
}
test('zero charge does not represent a transfer',()=>{
 const result=bookingToPaymentView({...row,bookingToPayment:{...p,stage:'zero_charge_completed',nextAction:null,reconciliation:'not_applicable'}},scope);
 assert.equal(result.next,'No payment required');
});
test('Jobs workspace mounts scoped read-only journey panel',()=>{
 const page=readFileSync(new URL('../../client/src/pages/BusinessJobsPage.tsx',import.meta.url),'utf8');
 assert.match(page,/<BookingToPaymentPanel key=/);
 assert.match(page,/bookingToPaymentView\(body\.data,\{companyId:job\.companyId,clientId:job\.clientId,jobId:job\.id,jobStatus:job\.status\}\)/);
 assert.match(page,/Check journey status/);
});
