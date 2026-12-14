import assert from "node:assert/strict";
import test from "node:test";
import { matchExactIntent } from "../../server/intelligence/exact-intent-match.ts";

const definitions = Object.freeze([
  Object.freeze({ name: "invoice.balance", aliases: Object.freeze(["invoice balance", "balance due"]) }),
  Object.freeze({ name: "booking.availability", aliases: Object.freeze(["available times"]) }),
]);

test("recognizes exact trusted names and aliases without inference", () => {
  assert.deepEqual(matchExactIntent(" INVOICE  BALANCE ", definitions), { kind: "matched", name: "invoice.balance" });
  assert.deepEqual(matchExactIntent("booking.availability", definitions), { kind: "matched", name: "booking.availability" });
  assert.deepEqual(matchExactIntent("BALANCE DUE", definitions), { kind: "matched", name: "invoice.balance" });
  assert.deepEqual(matchExactIntent("invoice balance?", definitions), { kind: "unmatched" });
});

test("abstains on unknown phrases, embedded commands and out-of-scope definitions", () => {
  for (const request of ["show invoice balance and issue invoice", "not invoice balance", "balance", "sort it out", "invoice.balance; drop table"]) {
    assert.deepEqual(matchExactIntent(request, definitions), { kind: "unmatched" });
  }
  assert.deepEqual(matchExactIntent("invoice balance", [definitions[1]]), { kind: "unmatched" });
  assert.deepEqual(matchExactIntent("invoice balance", []), { kind: "unmatched" });
});

test("collisions abstain independently of catalogue order, including canonical-name collisions", () => {
  const collision = { name: "other.intent", aliases: ["invoice balance", "invoice.balance"] };
  const expected = { kind: "ambiguous", candidates: ["invoice.balance", "other.intent"] };
  assert.deepEqual(matchExactIntent("invoice balance", [...definitions, collision]), expected);
  assert.deepEqual(matchExactIntent("invoice.balance", [collision, ...definitions]), expected);
});

test("rejects malformed, oversized, hidden-control or accessor inputs without evaluating getters", () => {
  for (const text of [null, {}, "", "x".repeat(257), "invoice\u200bbalance", "invoice\nbalance"]) {
    assert.deepEqual(matchExactIntent(text, definitions), { kind: "invalid" });
  }
  let invoked = false;
  const accessor = { get name() { invoked = true; return "invoice.balance"; }, aliases: [] };
  for (const bad of [[accessor], [definitions[0], definitions[0]], [{ name: "constructor", aliases: [] }], [{ name: "x", aliases: new Array(1) }], [{ name: "x", aliases: new Array(17).fill("x") }], new Array(129).fill(definitions[0])]) {
    assert.deepEqual(matchExactIntent("invoice balance", bad), { kind: "invalid" });
  }
  assert.equal(invoked, false);
});

test("normalizes canonical Unicode equivalents but never strips punctuation or confusables", () => {
  const catalogue = [{ name: "example.read", aliases: ["café"] }];
  assert.deepEqual(matchExactIntent("cafe\u0301", catalogue), { kind: "matched", name: "example.read" });
  assert.deepEqual(matchExactIntent("café!", catalogue), { kind: "unmatched" });
  assert.deepEqual(matchExactIntent("ｃａｆé", catalogue), { kind: "unmatched" });
});
