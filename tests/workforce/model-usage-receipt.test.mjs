import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectModelCallReceipt} from '../../server/workforce/runtime/model-usage-receipt.mjs';

const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const run='run-1';
const row=(overrides={})=>({company_id:A,run_id:run,call_id:C,attempt:1,outcome:'success',
 accounted_tokens:'14',accounted_micros:'23',actual_input_tokens:'10',actual_output_tokens:'4',...overrides});
function database(rows,scope=A){
 const calls=[];
 return {calls,async query(sql,args){
  calls.push([sql,args]);
  if(sql.startsWith('SELECT current_setting'))return {rows:[{company_id:scope}]};
  assert.match(sql,/WHERE company_id=\$1 AND run_id=\$2 AND call_id=\$3 ORDER BY attempt/);
  assert.deepEqual(args,[A,run,C]);
  return {rows};
 }};
}
test('known receipt prices remain distinct from billed charge and transport count',async()=>{
 const db=database([row()]);
 const result=await inspectModelCallReceipt(db,A,run,C);
 assert.deepEqual(result,{attempts:[{attempt:1,outcome:'success',usageKnown:true}],reservationCount:1,settledCount:1,
 knownUsageAttempts:1,unknownUsageAttempts:0,accountedTokens:'14',accountedMicros:'23',
 knownUsage:{inputTokens:'10',outputTokens:'4',totalTokens:'14',pricedMicros:'23'},
 allRecordedUsage:{inputTokens:'10',outputTokens:'4',totalTokens:'14',pricedMicros:'23'},providerCalls:null,billedMicros:null});
 assert.equal(Object.isFrozen(result),true);
 assert.equal(Object.isFrozen(result.attempts[0]),true);
});
test('unknown and pending usage never become zero or complete usage',async()=>{
 const pending=row({outcome:null,actual_input_tokens:null,actual_output_tokens:null,accounted_tokens:'300',accounted_micros:'300'});
 const first=await inspectModelCallReceipt(database([pending]),A,run,C);
 assert.equal(first.settledCount,0);
 assert.equal(first.knownUsage,null);
 assert.equal(first.allRecordedUsage,null);
 const retry=await inspectModelCallReceipt(database([{...pending,outcome:'rate_limited'},row({attempt:2})]),A,run,C);
 assert.equal(retry.reservationCount,2);
 assert.equal(retry.settledCount,2);
 assert.equal(retry.accountedTokens,'314');
 assert.equal(retry.accountedMicros,'323');
 assert.equal(retry.knownUsage.totalTokens,'14');
 assert.equal(retry.unknownUsageAttempts,1);
 assert.equal(retry.allRecordedUsage,null);
 assert.equal(retry.providerCalls,null);
});
test('large exact counts survive JSON without numeric rounding',async()=>{
 const large=row({accounted_tokens:'18014398509481984',actual_input_tokens:'9007199254740992',actual_output_tokens:'9007199254740992',accounted_micros:'9999999999999999999999999999999999999999'});
 const receipt=await inspectModelCallReceipt(database([large]),A,run,C);
 assert.equal(JSON.parse(JSON.stringify(receipt)).knownUsage.totalTokens,'18014398509481984');
 assert.equal(receipt.accountedMicros,large.accounted_micros);
});
test('missing, wrong scope and malformed receipts fail closed',async()=>{
 assert.equal(await inspectModelCallReceipt(database([]),A,run,C),null);
 const foreign=database([row()],B);
 await assert.rejects(inspectModelCallReceipt(foreign,A,run,C),/tenant scope mismatch/);
 assert.equal(foreign.calls.length,1);
 for(const rows of [[row({company_id:B})],[row({attempt:2})],[row(),row({attempt:2})],[row({actual_output_tokens:null})],[row({accounted_tokens:'13'})],[row({accounted_micros:'1e3'})],[row({outcome:'invented'})],[row({outcome:null})]]) {
  await assert.rejects(inspectModelCallReceipt(database(rows),A,run,C),/receipt/i);
 }
 await assert.rejects(inspectModelCallReceipt(database([]),A,run,'bad'),/identity/);
});
