import test from 'node:test';
import assert from 'node:assert/strict';
import { customerPath, propertiesPath, customerSearchPath, customerPayload, propertyPayload, canRemoveCustomer, scopedRows } from '../../client/src/lib/customer-directory.ts';
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
test('customer and property paths accept only identifiers and encode search',()=>{
 assert.equal(customerPath(A),'/api/desk/clients/'+A);
 assert.equal(propertiesPath(A,B),'/api/desk/clients/'+A+'/properties/'+B);
 assert.equal(customerSearchPath('  a & b '),'/api/desk/clients?search=a%20%26%20b');
 assert.throws(()=>customerPath('../other'));
 assert.throws(()=>propertiesPath(A,'x?companyId='+B));
 assert.throws(()=>customerSearchPath('x'.repeat(121)));
});
test('payloads explicitly whitelist fields and clear optional blanks',()=>{
 assert.deepEqual(customerPayload({name:' A ',email:' ',phone:'123',notes:' ',companyId:B}),{name:'A',email:null,phone:'123',notes:null});
 assert.deepEqual(propertyPayload({name:' ',address:' 1 Street ',city:'',state:'VIC',zip:'3000',notes:' ',companyId:B}),{name:null,address:'1 Street',city:null,state:'VIC',zip:'3000',notes:null});
});
test('tenant response guard rejects foreign rows; deletion is manager-only',()=>{
 assert.deepEqual(scopedRows([{companyId:A}],A),[{companyId:A}]);
 assert.throws(()=>scopedRows([{companyId:B}],A));
 for(const role of ['member',null,undefined,'administrator']) assert.equal(canRemoveCustomer(role),false);
 for(const role of ['owner','admin']) assert.equal(canRemoveCustomer(role),true);
});
