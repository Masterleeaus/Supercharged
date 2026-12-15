import test from 'node:test';
import assert from 'node:assert/strict';
import { dueWallClockSlots, nextWallClockSlot } from '../../server/workforce/smart-tasks/schedule-slots.ts';

const ms = value => Date.parse(value);
const schedule = (patch = {}) => ({every:'1d',at:'09:00',timezone:'Australia/Melbourne',anchorDate:'2026-01-01',...patch});
const dates = slots => slots.map(s=>new Date(s.dueAt).toISOString());

test('Melbourne daily local schedule survives both DST transitions without drift', () => {
  const s = schedule();
  assert.deepEqual(dates(dueWallClockSlots(s,ms('2026-04-03T00:00:00Z'),ms('2026-04-06T00:00:00Z'))),
    ['2026-04-03T22:00:00.000Z','2026-04-04T23:00:00.000Z','2026-04-05T23:00:00.000Z']);
  assert.deepEqual(dates(dueWallClockSlots(s,ms('2026-10-02T00:00:00Z'),ms('2026-10-05T00:00:00Z'))),
    ['2026-10-02T23:00:00.000Z','2026-10-03T22:00:00.000Z','2026-10-04T22:00:00.000Z']);
});

test('spring-forward nonexistent time is skipped and fall-back repeated time fires once', () => {
  const s = schedule({at:'02:30'});
  const spring = dueWallClockSlots(s,ms('2026-10-02T00:00:00Z'),ms('2026-10-05T00:00:00Z'));
  assert.deepEqual(spring.map(x=>x.localDate),['2026-10-03','2026-10-05']);
  const fold = dueWallClockSlots(s,ms('2026-04-04T00:00:00Z'),ms('2026-04-05T00:00:00Z'));
  assert.deepEqual(dates(fold),['2026-04-04T15:30:00.000Z']);
  assert.equal(fold[0].ref,'schedule:2026-04-04T15:30:00.000Z');
  assert.equal(nextWallClockSlot(s,fold[0].dueAt).localDate,'2026-04-06');
});

test('multi-day schedule is anchored to local dates across DST and restart', () => {
  const s = schedule({every:'2d',anchorDate:'2026-04-03'});
  const start = ms('2026-04-02T00:00:00Z'), end = ms('2026-04-10T00:00:00Z');
  const slots = dueWallClockSlots(s,start,end);
  assert.deepEqual(slots.map(x=>x.localDate),['2026-04-03','2026-04-05','2026-04-07','2026-04-09']);
  assert.deepEqual(dueWallClockSlots(s,slots[1].dueAt,end),slots.slice(2));
  assert.deepEqual(nextWallClockSlot(s,slots[1].dueAt),slots[2]);
  assert.deepEqual(dueWallClockSlots(s,start,end),slots);
});

test('Lord Howe half-hour DST and non-hour timezone offsets remain calendar based', () => {
  const s = schedule({timezone:'Australia/Lord_Howe'});
  const slots = dueWallClockSlots(s,ms('2026-04-03T00:00:00Z'),ms('2026-04-06T00:00:00Z'));
  assert.equal(slots[1].dueAt-slots[0].dueAt,24.5*3600000);
  const india = nextWallClockSlot(schedule({timezone:'Asia/Kolkata'}),ms('2026-04-03T00:00:00Z'));
  assert.equal(new Date(india.dueAt).toISOString(),'2026-04-03T03:30:00.000Z');
});

test('no future, pre-anchor or repeated watermark slot; invalid configurations fail closed', () => {
  const s = schedule({timezone:'UTC',anchorDate:'2026-04-05'});
  const start = ms('2026-04-03T00:00:00Z');
  assert.deepEqual(dueWallClockSlots(s,start,ms('2026-04-05T08:59:59Z')),[]);
  const slot = nextWallClockSlot(s,start);
  assert.equal(slot.dueAt,ms('2026-04-05T09:00:00Z'));
  assert.deepEqual(dueWallClockSlots(s,start,slot.dueAt),[slot]);
  assert.deepEqual(dueWallClockSlots(s,slot.dueAt,slot.dueAt),[]);
  for(const patch of [{every:'1h'},{every:'0d'},{at:'24:00'},{timezone:'UTC+10'},{timezone:'Invalid/Zone'},{anchorDate:'2026-02-30'}]) {
    assert.throws(()=>nextWallClockSlot(schedule(patch),start),TypeError);
  }
  assert.throws(()=>dueWallClockSlots(s,start,start-1),RangeError);
  assert.throws(()=>dueWallClockSlots(s,start,start+32*86400000),RangeError);
  assert.throws(()=>nextWallClockSlot(s,NaN),TypeError);
});
