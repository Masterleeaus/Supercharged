import test from 'node:test';
import assert from 'node:assert/strict';
import {loadNewServiceDraft,saveNewServiceDraft,clearNewServiceDraft} from '../../client/src/lib/initial-service-draft.ts';
import {emptyService} from '../../client/src/lib/business-service-form.ts';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',creationId='33333333-3333-4333-8333-333333333333';
function storage(){const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};}
test('new service resumes an incomplete draft but uncertain save keeps exact creation identity',()=>{
 const s=storage(),draft={creationId,fields:{...emptyService(),name:'Clean'},pending:false};
 assert.equal(saveNewServiceDraft(s,A,'owner',draft),true);
 assert.deepEqual(loadNewServiceDraft(s,A,'owner'),draft);
 assert.equal(loadNewServiceDraft(s,B,'owner'),null);
 assert.equal(loadNewServiceDraft(s,A,'other'),null);
 assert.equal(saveNewServiceDraft(s,A,'owner',{...draft,pending:true}),false);
 const pending={...draft,pending:true,fields:{...draft.fields,rate:'85.00',currency:'AUD'}};
 assert.equal(saveNewServiceDraft(s,A,'owner',pending),true);
 assert.deepEqual(loadNewServiceDraft(s,A,'owner'),pending);
 assert.equal(clearNewServiceDraft(s,A,'owner'),true);
 assert.equal(loadNewServiceDraft(s,A,'owner'),null);
});
