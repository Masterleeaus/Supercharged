import test from 'node:test';
import assert from 'node:assert/strict';
import {transition,activeView,TTL} from '../../scripts/agent-roster.mjs';
const empty={version:1,bootstrapPending:false,claims:[]};
const a={type:'claim',session:'one',issue:629,slice:'customer',branch:'one',paths:['server/routes']};
test('bootstrap blocks writes',()=>assert.throws(()=>transition({...empty,bootstrapPending:true},a,0)));
test('claim expiry and quarantine',()=>{const s=transition(empty,a,0);assert.equal(activeView(s,0).length,1);assert.equal(activeView(s,TTL).length,0);assert.throws(()=>transition(s,{...a,session:'two',branch:'two',slice:'other',paths:['server/routes/a.ts']},TTL));});
test('renew and release ownership',()=>{let s=transition(empty,a,0);const id=s.claims[0].id;assert.throws(()=>transition(s,{type:'release',id,session:'two',evidence:'PR'},1));s=transition(s,{type:'renew',id,session:'one'},1);assert.equal(Date.parse(s.claims[0].expiresUtc),TTL+1);s=transition(s,{type:'release',id,session:'one',evidence:'PR'},2);assert.equal(activeView(s,2).length,0);assert.equal(transition(s,a,3).claims.length,2);});
test('reject traversal',()=>assert.throws(()=>transition(empty,{...a,paths:['server/../shared']},0)));
