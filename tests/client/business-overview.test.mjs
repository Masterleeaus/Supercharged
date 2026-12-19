import test from "node:test";
import assert from "node:assert/strict";
import { bookingWindow, bookingOverview, quoteOverview, jobOverview, invoiceOverview } from "../../client/src/lib/business-overview.ts";
const company = "company-a";
const now = Date.parse("2026-12-17T12:00:00Z");
const quote = (id, status, workOrderId = null) => ({ id, companyId: company, status, workOrderId });
const job = (id, status) => ({ id, companyId: company, status });
const invoice = (id, status, paidCents, currency = "AUD", dueAt = null) => ({ id, companyId: company, status, paidCents, currency, dueAt, subtotalCents: 1000, taxCents: 100, totalCents: 1100 });
const calendar = id => ({ id, name: "Calendar " + id, timezone: "Australia/Melbourne" });
const booking = (id, calendarId, status, startsAt) => ({ id, calendarId, status, version: 1, startsAt, endsAt: new Date(Date.parse(startsAt) + 3600000).toISOString() });
test("quote states and linked job counts use recorded values only", () => {
  assert.deepEqual(quoteOverview([quote("1","sent"),quote("2","draft"),quote("3","approved"),quote("4","approved","job"),quote("5","declined")], company), { reviewed:5, limited:false, sent:1, drafts:1, approvedUnlinked:1 });
});
test("jobs count only scheduled and in-progress as active", () => {
  assert.deepEqual(jobOverview([job("1","draft"),job("2","scheduled"),job("3","in_progress"),job("4","completed"),job("5","cancelled")],company), { reviewed:5, limited:false, active:2, drafts:1, inProgress:1 });
});
test("full page is explicitly limited and empty successful page is zero", () => {
  assert.equal(quoteOverview(Array.from({length:100},(_,i)=>quote(String(i),"sent")),company).limited,true);
  assert.equal(jobOverview([],company).active,0);
  assert.throws(()=>jobOverview(Array.from({length:101},(_,i)=>job(String(i),"draft")),company));
});
test("reject foreign company, duplicates, missing linkage and unrecognised status", () => {
  assert.throws(()=>quoteOverview([{...quote("1","sent"),companyId:"other"}],company));
  assert.throws(()=>jobOverview([job("1","draft"),job("1","scheduled")],company));
  assert.throws(()=>jobOverview([job("1","unknown")],company));
  assert.throws(()=>quoteOverview([{id:"1",companyId:company,status:"approved"}],company));
  assert.throws(()=>invoiceOverview(null,company,now));
});
test("invoice balances and recorded payments stay separate by currency", () => {
  const result = invoiceOverview([invoice("1","sent",0,"AUD","2026-12-16T00:00:00Z"),invoice("2","partial",200),invoice("3","paid",1100,"USD"),invoice("4","draft",0),invoice("5","void",0)],company,now);
  assert.equal(result.unpaid,2); assert.equal(result.pastDue,1); assert.equal(result.drafts,1);
  assert.deepEqual(result.totals,[{currency:"AUD",outstanding:2000,recordedPaid:200},{currency:"USD",outstanding:0,recordedPaid:1100}]);
});
test("invalid invoice arithmetic, currency and due dates are not converted to zero", () => {
  assert.throws(()=>invoiceOverview([invoice("1","partial",1101)],company,now));
  assert.throws(()=>invoiceOverview([invoice("1","sent",0,"bad")],company,now));
  assert.throws(()=>invoiceOverview([invoice("1","sent",0,"AUD","invalid")],company,now));
});
test("booking window counts future confirmed/waitlisted only and sorts next bookings", () => {
  const rows = [booking("a",1,"confirmed","2026-12-20T00:00:00Z"),booking("b",1,"confirmed","2026-12-17T13:00:00Z"),booking("c",1,"waitlisted","2026-12-18T00:00:00Z"),booking("d",1,"cancelled","2026-12-18T00:00:00Z"),booking("e",1,"confirmed","2026-12-17T10:00:00Z"),booking("f",1,"confirmed","2026-12-24T12:00:00Z")];
  const result = bookingOverview([calendar(1)],[{calendarId:1,rows}],now);
  assert.equal(result.confirmed,2); assert.equal(result.waitlisted,1); assert.deepEqual(result.next.map(x=>x.id),["b","a"]);
  assert.equal(bookingWindow(now).toDay,"2026-12-25");
});
test("booking coverage caps calendars and rejects missing or wrong calendar pages", () => {
  const calendars = Array.from({length:6},(_,i)=>calendar(i+1));
  const pages = calendars.slice(0,5).map(c=>({calendarId:c.id,rows:[]}));
  assert.equal(bookingOverview(calendars,pages,now).limited,true);
  assert.equal(bookingOverview(calendars,pages,now).calendarsReviewed,5);
  assert.throws(()=>bookingOverview(calendars,pages.slice(1),now));
  assert.throws(()=>bookingOverview([calendar(1)],[{calendarId:1,rows:[booking("x",2,"confirmed","2026-12-18T00:00:00Z")]}],now));
});

test("booking overview refuses duplicate canonical booking IDs across calendar snapshots", () => {
  const startsAt = "2026-12-18T00:00:00Z";
  const before = booking("moved", 1, "confirmed", startsAt);
  const after = { ...booking("moved", 2, "confirmed", startsAt), version: 2 };
  assert.throws(() => bookingOverview([calendar(1), calendar(2)], [
    { calendarId: 1, rows: [before] }, { calendarId: 2, rows: [after] },
  ], now), /Calendar coverage unavailable/);
});
