import { test } from "node:test";
import assert from "node:assert/strict";
import { snapshotServicePrice } from "../../server/modules/business/service-pricing.mjs";

const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";
const service = () => ({
  id: "00000000-0000-4000-8000-000000000003", companyId: A,
  active: true, pricingMode: "fixed", rateCents: 8500, currency: "AUD",
});

test("fixed price is independent of duration", () => {
  assert.equal(snapshotServicePrice(A, service(), 90).subtotalCents, 8500);
});
test("hourly price rounds half-up in integer cents", () => {
  assert.equal(snapshotServicePrice(A, { ...service(), pricingMode: "hourly", rateCents: 1001 }, 90).subtotalCents, 1502);
});
test("zero prices are valid", () => {
  assert.equal(snapshotServicePrice(A, { ...service(), rateCents: 0 }, 60).subtotalCents, 0);
});
test("cross-company, inactive or absent services and invalid scope fail closed", () => {
  for (const row of [{ ...service(), companyId: B }, { ...service(), active: false }, null, { ...service(), id: "" }]) {
    assert.throws(() => snapshotServicePrice(A, row, 60), /Service unavailable/);
  }
  assert.throws(() => snapshotServicePrice("", service(), 60), /Service unavailable/);
});
test("invalid money, duration, currency or pricing mode is rejected", () => {
  for (const rateCents of [-1, 1.5, NaN, Infinity, 2147483648, "100"]) {
    assert.throws(() => snapshotServicePrice(A, { ...service(), rateCents }, 60), /Invalid rate/);
  }
  for (const duration of [0, 4, 481, 30.5, "60"]) {
    assert.throws(() => snapshotServicePrice(A, service(), duration), /Invalid duration/);
  }
  assert.throws(() => snapshotServicePrice(A, { ...service(), currency: "aud" }, 60), /Invalid currency/);
  assert.throws(() => snapshotServicePrice(A, { ...service(), pricingMode: "unknown" }, 60), /Invalid pricing mode/);
});
test("subtotal overflow is refused", () => {
  assert.throws(() => snapshotServicePrice(A, { ...service(), pricingMode: "hourly", rateCents: 2147483647 }, 480), /Price exceeds/);
});
test("snapshot is independent of later catalogue edits and ignores unrelated input fields", () => {
  const row = { ...service(), subtotalCents: 1 };
  const snapshot = snapshotServicePrice(A, row, 60);
  row.rateCents = 1;
  assert.equal(snapshot.subtotalCents, 8500);
  assert.equal(snapshot.rateCents, 8500);
  assert.equal(Object.isFrozen(snapshot), true);
});
