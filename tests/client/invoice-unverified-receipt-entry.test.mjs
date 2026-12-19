import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const page=readFileSync(new URL('../../client/src/pages/BusinessInvoicesPage.tsx',import.meta.url),'utf8');
const rule=page.match(/const newReceiptBlocked=(.+);/)?.[1];
assert.ok(rule);
const blocked=new Function('retry','receipts','return '+rule);

test('unverified history blocks new entries without blocking the exact saved retry',()=>{
 assert.equal(blocked({payment:null},{data:{evidence:'unverified'}}),true);
 assert.equal(blocked({payment:{idempotencyKey:'saved'}},{data:{evidence:'unverified'}}),false);
 assert.equal(blocked({payment:null},{data:{evidence:'recorded'}}),false);
 assert.equal(blocked({payment:null},{}),false);
 const handler=page.match(/const record=\(e:FormEvent\)=>\{([\s\S]+?)\n  \};/)?.[1];
 assert.ok(handler);
 assert.ok(handler.includes('if(newReceiptBlocked)')&&handler.indexOf('if(newReceiptBlocked)')<handler.indexOf('payment.mutate('));
 assert.match(page,/disabled=\{locked\|\|newReceiptBlocked\|\|/);
});
