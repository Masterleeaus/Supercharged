import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initialCalendarDefaults, loadCalendarDraft, saveCalendarDraft, clearCalendarDraft, seedCalendarDraft } from '../../client/src/lib/initial-calendar-draft.ts';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',now=1000000000;
function storage(){const data=new Map();return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};}
test('draft survives reload in the same tab only, never includes confirmation or other scope',()=>{
 const s=storage(),draft=initialCalendarDefaults('Australia/Melbourne');draft.hours[0].start='07:30';draft.buffer='15';
 assert.equal(saveCalendarDraft(s,A,'owner',draft,now),true);
 assert.deepEqual(loadCalendarDraft(s,A,'owner',now+1),draft);
 assert.equal(loadCalendarDraft(s,B,'owner',now+1),null);
 assert.equal(loadCalendarDraft(s,A,'other',now+1),null);
 assert.equal(loadCalendarDraft(storage(),A,'owner',now+1),null);
 assert.doesNotMatch([...s.data.values()][0],/confirmed|consent|token/i);
 clearCalendarDraft(s,A,'owner');assert.equal(loadCalendarDraft(s,A,'owner',now+1),null);
});
test('expired, malformed, mismatched or injected drafts are discarded',()=>{
 const s=storage(),draft=initialCalendarDefaults('UTC');
 assert.equal(saveCalendarDraft(s,A,'owner',{...draft,confirmed:true},now),false);
 assert.equal(saveCalendarDraft(s,A,'owner',{...draft,hours:[...draft.hours.slice(0,6),draft.hours[0]]},now),false);
 assert.equal(saveCalendarDraft(s,A,'owner',draft,now),true);
 assert.equal(loadCalendarDraft(s,A,'owner',now+86400000),null);
 saveCalendarDraft(s,A,'owner',draft,now);
 const k=[...s.data.keys()][0];s.setItem(k,'{malformed');
 assert.equal(loadCalendarDraft(s,A,'owner',now),null);
 const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}};
 assert.equal(loadCalendarDraft(blocked,A,'owner',now),null);assert.equal(saveCalendarDraft(blocked,A,'owner',draft,now),false);
});
test('mounted first calendar always requires new confirmation and clears after verified success',()=>{
 const source=readFileSync(new URL('../../client/src/components/business/InitialCalendarSetup.tsx',import.meta.url),'utf8');
 assert.match(source,/useState\(false\)/);
 assert.match(source,/const \[confirmed,setConfirmed\]=useState\(false\)/);
 assert.match(source,/if\(sending.current\|\|verificationPending\|\|!confirmed\|\|scopeLost\)return/);
 assert.match(source,/onSuccess:result=>\{[\s\S]*?clearCalendarDraft\(window.sessionStorage,companyId,actorId\)/);
 assert.match(source,/expectedCompanyId:companyId,expectedActorId/);
});

test('starter handoff preserves the first edited calendar and isolates scope',()=>{
 const s=storage(),suggestion=initialCalendarDefaults('Australia/Perth');
 assert.deepEqual(seedCalendarDraft(s,A,'owner',suggestion,now),suggestion);
 const edited=initialCalendarDefaults('Australia/Melbourne');edited.hours[0].start='07:30';saveCalendarDraft(s,A,'owner',edited,now+1);
 assert.deepEqual(seedCalendarDraft(s,A,'owner',suggestion,now+2),edited);
 assert.deepEqual(seedCalendarDraft(s,B,'owner',suggestion,now+2),suggestion);
 assert.deepEqual(loadCalendarDraft(s,A,'owner',now+3),edited);
 const page=readFileSync(new URL('../../client/src/pages/BusinessServicesPage.tsx',import.meta.url),'utf8');
 assert.match(page,/calendars\.data\.length===0\)\{try\{setStarterCalendar\(seedCalendarDraft/);
 assert.match(page,/suggestedDraft=\{starterCalendar\?\?undefined\}/);
});
