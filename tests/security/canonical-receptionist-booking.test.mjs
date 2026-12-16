import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanonicalReceptionistBooking } from '../../server/modules/comms/canonical-receptionist-booking.ts';
import { createBookingService, createMemoryBookingStorage } from '../../server/modules/chatbot/bookings/index.ts';

const co = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const serviceId = 'aaaaaaaa-0000-4000-8000-000000000001';
const slot = '2027-01-16T01:00:00.000Z';
const everyDay = Object.fromEntries(['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].map(d => [d,{enabled:true,start:'00:00',end:'23:59'}]));
const request = { companyId:co, provider:'voice', callId:'call-1', serviceId, slotStartIso:slot,
  caller:{name:'Test Customer',email:'test@example.test',phone:'+61400000000',timezone:'Australia/Melbourne'} };

async function world() {
  const storage = createMemoryBookingStorage({services:[{id:serviceId,companyId:co,pricingMode:'fixed',rateCents:12000,currency:'AUD',durationMinutes:60,active:true,version:4}]});
  const bookings = createBookingService({storage, now:()=>new Date('2027-01-15T00:00:00Z'),enabled:true});
  const calendar = await bookings.createCalendar(co,{name:'Front desk',timezone:'Australia/Melbourne',availability:everyDay,buffer_minutes:0});
  const binding = {companyId:co, serviceId, calendarId:calendar.id,durationMinutes:60};
  const approvals = [];
  const deps = {bookings, resolveService:async()=>binding, authorize:async()=>true,
    gate:{gateAction:async r=>{approvals.push(r);return {status:'approved'};}}};
  return {storage,bookings,calendar,binding,approvals,deps,adapter:createCanonicalReceptionistBooking(deps)};
}

test('canonical booking persists service, price, duration and stable call replay', async()=>{
  const w=await world();
  const first=await w.adapter.book(request);
  assert.equal(first.outcome,'executed');
  // A fresh adapter over the same canonical service still uses the same request ledger.
  const again=await createCanonicalReceptionistBooking(w.deps).book(request);
  assert.equal(again.bookingUid,first.bookingUid);
  const rows=await w.bookings.listAppointments(co,w.calendar.id,{from:'2027-01-15T00:00:00Z',to:'2027-01-17T00:00:00Z'});
  assert.equal(rows.length,1);
  assert.equal(rows[0].serviceId,serviceId);
  assert.equal(rows[0].serviceVersion,4);
  assert.equal(rows[0].priceCents,12000);
  assert.equal(rows[0].currency,'AUD');
  assert.equal(rows[0].endsAt.toISOString(),'2027-01-16T02:00:00.000Z');
  assert.equal(w.approvals[0].params.service_id,serviceId);
  assert.equal(w.approvals[0].params.idempotencyKey,w.approvals[1].params.idempotencyKey);
  assert.equal(Object.hasOwn(w.approvals[0].params,'price_cents'),false);
  await assert.rejects(w.adapter.book({...request,slotStartIso:'2027-01-16T03:00:00.000Z'}),e=>e.status===409);
});
test('canonical booking refuses a foreign service binding or missing approval',async()=>{
  const w=await world();
  w.binding.companyId=other;
  assert.equal((await w.adapter.book(request)).outcome,'failed');
  assert.equal(w.approvals.length,0);
  w.binding.companyId=co;
  w.deps.gate.gateAction=async()=>({status:'pending'});
  assert.equal((await w.adapter.book(request)).reason,'awaiting_approval');
  w.deps.gate.gateAction=async()=>({status:'approved'});
  w.deps.authorize=async()=>false;
  assert.equal((await w.adapter.book(request)).reason,'gate_denied');
  assert.equal((await w.bookings.listAppointments(co,w.calendar.id,{from:'2027-01-15T00:00:00Z',to:'2027-01-17T00:00:00Z'})).length,0);
});
test('canonical overlap rules still refuse a new call for an occupied slot',async()=>{
  const w=await world();
  assert.equal((await w.adapter.book(request)).outcome,'executed');
  await assert.rejects(w.adapter.book({...request,callId:'call-2'}),e=>e.status===409);
});
