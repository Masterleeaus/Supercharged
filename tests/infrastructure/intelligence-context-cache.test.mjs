import test from "node:test";
import assert from "node:assert/strict";
import { ScopedContextCache } from "../../server/intelligence/context-cache.ts";

const key = { companyId: "c1", actorId: "a1", permissionRevision: "p1", recordId: "booking-1", recordRevision: "r1", purpose: "booking", field: "duration" };
test("each scope dimension is required for a cache hit", () => {
  const cache = new ScopedContextCache();
  assert.equal(cache.set(key, 60, 200, 100), true);
  for (const field of Object.keys(key)) assert.equal(cache.get({ ...key, [field]: "different" }, 101), undefined);
  assert.deepEqual(cache.get(key, 101), { value: 60, expiresAt: 200 });
  assert.equal(Object.isFrozen(cache.get(key, 101)), true);
});
test("source expiry and maximum TTL cap the lifetime; reads do not extend it", () => {
  const cache = new ScopedContextCache(3, 10);
  assert.equal(cache.set(key, false, 1000, 100), true);
  assert.deepEqual(cache.get(key, 109), { value: false, expiresAt: 110 });
  assert.equal(cache.get(key, 110), undefined);
  assert.equal(cache.set(key, null, 112, 110), true);
  assert.equal(cache.get(key, 112), undefined);
  assert.equal(cache.set(key, 60, 112, 112), false);
});
test("capacity uses least recently used eviction", () => {
  const cache = new ScopedContextCache(2);
  const b = { ...key, field: "b" }, c = { ...key, field: "c" };
  cache.set(key, 1, 200, 100);
  cache.set(b, 2, 200, 100);
  cache.get(key, 101);
  cache.set(c, 3, 200, 101);
  assert.equal(cache.get(b, 101), undefined);
  assert.equal(cache.get(key, 101).value, 1);
  assert.equal(cache.get(c, 101).value, 3);
});
test("actor and company invalidation remain isolated", () => {
  const cache = new ScopedContextCache();
  const a2 = { ...key, actorId: "a2" }, c2 = { ...key, companyId: "c2" };
  for (const k of [key, a2, c2]) cache.set(k, 1, 200, 100);
  cache.invalidateActor("c1", "a1");
  assert.equal(cache.get(key, 101), undefined);
  assert.equal(cache.get(a2, 101).value, 1);
  cache.invalidateCompany("c1");
  assert.equal(cache.get(a2, 101), undefined);
  assert.equal(cache.get(c2, 101).value, 1);
  cache.clear();
  assert.equal(cache.get(c2, 101), undefined);
});
test("malformed inputs, getters and reversed clocks fail closed", () => {
  const cache = new ScopedContextCache();
  assert.throws(() => new ScopedContextCache(0));
  assert.throws(() => new ScopedContextCache(1, Infinity));
  assert.equal(cache.set(key, Infinity, 200, 100), false);
  assert.equal(cache.set(key, "x".repeat(2049), 200, 100), false);
  let invoked = false;
  const bad = { ...key, get companyId() { invoked = true; return "c1"; } };
  assert.equal(cache.set(bad, 1, 200, 100), false);
  assert.equal(invoked, false);
  assert.equal(cache.set({ ...key, extra: "x" }, 1, 200, 100), false);
  cache.set(key, 1, 200, 100);
  assert.equal(cache.get(key, 99), undefined);
  assert.equal(cache.get(key, 101), undefined);
  cache.set(key, 1, 200, 101);
  assert.equal(cache.get(key, NaN), undefined);
  assert.equal(cache.get(key, 102), undefined);
});
