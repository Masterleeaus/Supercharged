import assert from "node:assert/strict";
import test from "node:test";
import { recordHref, linkedRecord, invoiceQuoteHref, linkedInvoiceQuote, bookingQuotesHref, linkedBookingQuote, quotesForBooking } from "../../client/src/lib/business-record-links.ts";
const company = "11111111-1111-4111-8111-111111111111", other = "22222222-2222-4222-8222-222222222222", id = "ABCDEF12-1234-4123-8123-123456789ABC";
test("all record links round-trip through their native destinations", () => {
  for (const [kind, path] of Object.entries({customer:"customers",quote:"quotes",job:"jobs",invoice:"invoices"})) {
    const url = new URL(recordHref(kind,id,company),"https://example.test");
    assert.equal(url.pathname,"/app/"+path);
    assert.equal(linkedRecord(url.search,company),id.toLowerCase());
  }
});
test("wrong company or absent workspace never selects a record", () => {
  assert.equal(linkedRecord("?record="+id,company),null);
  assert.equal(linkedRecord("?record="+id+"&workspace="+other,company),null);
  assert.equal(linkedRecord(new URL(recordHref("job",id,company),"https://example.test").search,other),null);
});
test("invalid identifiers and unknown destinations cannot produce a link", () => {
  for (const bad of ["", "../admin", "javascript:alert(1)", id+"x"]) {
    assert.equal(recordHref("job",bad,company),null);
    assert.equal(recordHref("job",id,bad),null);
    assert.equal(linkedRecord("?record="+encodeURIComponent(bad)+"&workspace="+company,company),null);
  }
  assert.equal(recordHref("constructor",id,company),null);
});
test("ambiguous repeated record and workspace parameters are rejected", () => {
  assert.equal(linkedRecord("?record="+id+"&record="+other+"&workspace="+company,company),null);
  assert.equal(linkedRecord("?record="+id+"&workspace="+company+"&workspace="+company,company),null);
});
test("invoice review carries a quote selection, never an invoice record selection", () => {
  const url = new URL(invoiceQuoteHref(id,company),"https://example.test");
  assert.equal(url.pathname,"/app/invoices");
  assert.equal(linkedInvoiceQuote(url.search,company),id.toLowerCase());
  assert.equal(linkedRecord(url.search,company),null);
  assert.equal(linkedInvoiceQuote(url.search,other),"");
});
test("invalid or ambiguous invoice review hints are ignored", () => {
  assert.equal(invoiceQuoteHref("invalid",company),null);
  assert.equal(invoiceQuoteHref(id,"invalid"),null);
  assert.equal(linkedInvoiceQuote("?quote="+id+"&workspace="+company+"&record="+other,company),"");
  assert.equal(linkedInvoiceQuote("?quote="+id+"&quote="+id+"&workspace="+company,company),"");
  assert.equal(linkedInvoiceQuote("?quote=invalid&workspace="+company,company),"");
});

test("booking references round-trip without case changes", () => {
  const booking = "Booking-ABC123";
  const url = new URL(bookingQuotesHref(booking,company),"https://example.test");
  assert.equal(url.pathname,"/app/quotes");
  assert.equal(linkedBookingQuote(url.search,company),booking);
  assert.equal(linkedBookingQuote(url.search,other),null);
  assert.equal(linkedRecord(url.search,company),null);
});
test("booking quote hints reject malformed or ambiguous identifiers", () => {
  for (const bad of ["", "../admin", "x".repeat(65), "booking/a"]) assert.equal(bookingQuotesHref(bad,company),null);
  assert.equal(linkedBookingQuote("?booking=a&booking=b&workspace="+company,company),null);
  assert.equal(linkedBookingQuote("?booking=a&workspace="+company+"&record="+id,company),null);
  assert.equal(linkedBookingQuote("?booking=a&workspace="+company+"&workspace="+other,company),null);
  assert.equal(linkedBookingQuote("?booking=a",company),null);
});
test("booking quote filter retains all exact linked versions only in the current company", () => {
  const rows = [
    {id:"original",companyId:company,bookingId:"Booking-ABC",bookingVersion:1},
    {id:"replacement",companyId:company,bookingId:"Booking-ABC",bookingVersion:2},
    {id:"case-mismatch",companyId:company,bookingId:"booking-abc"},
    {id:"unrelated",companyId:company,bookingId:null},
    {id:"foreign",companyId:other,bookingId:"Booking-ABC"}
  ];
  assert.deepEqual(quotesForBooking(rows,company,"Booking-ABC").map(q=>q.id),["original","replacement"]);
  assert.equal(quotesForBooking(rows,company,null).length,4);
  assert.deepEqual(quotesForBooking(rows,company,"missing"),[]);
});
