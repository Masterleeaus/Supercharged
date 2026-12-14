import test from "node:test";
import assert from "node:assert/strict";
import { suggestStarter, confirmedStarterService, confirmedStarterCalendar } from "../../server/modules/business/onboarding-starter.mjs";

const input = { industry: "cleaning", currency: "AUD", timezone: "Australia/Melbourne" };

test("versioned independent suggestions are deterministic and never publish guessed prices", () => {
  const plan = suggestStarter(input);
  assert.deepEqual(plan, suggestStarter(input));
  assert.equal(plan.version, 1);
  assert.equal(plan.services.length, 2);
  assert.equal(plan.staffing, "solo");
  assert.equal(plan.taxRegistration, null);
  assert.equal(plan.externalConsent, null);
  assert.equal(plan.requiresConfirmation, true);
  assert.ok(plan.services.every(service => service.rateCents === null && service.pricingMode === null));
  plan.services[0].name = "Changed";
  plan.hours[0].start = "00:00";
  assert.equal(suggestStarter(input).services[0].name, "Regular clean");
  assert.equal(suggestStarter(input).hours[0].start, "09:00");
});

test("all supported industries have distinct suggestions; local timezone and currency stay explicit", () => {
  const names = ["cleaning", "gardening", "trades", "general"].map(industry =>
    suggestStarter({ ...input, industry, currency: "NZD", timezone: "Pacific/Auckland" }));
  assert.equal(new Set(names.map(plan => plan.services[0].name)).size, 4);
  assert.ok(names.every(plan => plan.timezone === "Pacific/Auckland" && plan.currency === "NZD"));
});

test("untrusted authority, inherited properties, getters and invalid values are rejected", () => {
  for (const bad of [null, [], Object.create(input), { ...input, companyId: "other" },
    { ...input, industry: "__proto__" }, { ...input, industry: {} }, { ...input, timezone: "+10:00" },
    { ...input, timezone: "Unknown/Zone" }, { ...input, currency: "aud" },
    { ...input, get industry() { throw new Error("getter executed"); } }]) {
    assert.throws(() => suggestStarter(bad), error => error.message !== "getter executed");
  }
});

test("canonical service validation requires explicit pricing and rejects invalid rates", () => {
  const suggestion = suggestStarter(input).services[0];
  assert.throws(() => confirmedStarterService(suggestion));
  assert.throws(() => confirmedStarterService({ ...suggestion, pricingMode: "fixed", rateCents: -1 }));
  const confirmed = confirmedStarterService({ ...suggestion, pricingMode: "fixed", rateCents: 0 });
  assert.equal(confirmed.rateCents, 0);
  assert.equal(confirmed.currency, "AUD");
  assert.equal(confirmed.active, true);
  assert.throws(() => confirmedStarterService({ ...suggestion, pricingMode: "fixed", rateCents: 100, companyId: "other" }));
});

const calendarInput = () => ({
  version: 1, name: " My calendar ", timezone: input.timezone, hours: suggestStarter(input).hours, bufferMinutes: 15,
});

test("confirmed starter hours use canonical calendar fields and leave omitted days closed", () => {
  const value = confirmedStarterCalendar(calendarInput());
  assert.equal(value.name, "My calendar");
  assert.equal(value.timezone, input.timezone);
  assert.equal(value.buffer_minutes, 15);
  assert.deepEqual(value.availability.monday, { enabled: true, start: "09:00", end: "17:00" });
  assert.equal(value.availability.saturday, undefined);
  assert.equal(value.availability.sunday, undefined);
  assert.deepEqual(confirmedStarterCalendar({ ...calendarInput(), hours: [] }).availability, {});
  assert.deepEqual(confirmedStarterCalendar({ ...calendarInput(), hours: [{ day: 7, start: "08:00", end: "12:00" }] }).availability,
    { sunday: { enabled: true, start: "08:00", end: "12:00" } });
});

test("confirmation rejects stale versions, duplicate days, unsafe hours and implied preferences", () => {
  const base = calendarInput();
  for (const patch of [{ version: 2 }, { timezone: "+10:00" }, { timezone: "Unknown/Zone" },
    { bufferMinutes: undefined }, { bufferMinutes: -1 }, { bufferMinutes: 241 }, { companyId: "other" },
    { hours: [base.hours[0], base.hours[0]] }, { hours: [{ day: 0, start: "09:00", end: "17:00" }] },
    { hours: [{ day: 1, start: "17:00", end: "09:00" }] }, { hours: [{ day: 1, start: "25:00", end: "26:00" }] },
    { hours: [{ day: 1, start: "09:00", end: "17:00", companyId: "other" }] }, { hours: Array(1) }]) {
    assert.throws(() => confirmedStarterCalendar({ ...base, ...patch }));
  }
  const hours = [];
  Object.defineProperty(hours, "0", { get() { throw new Error("getter executed"); } });
  assert.throws(() => confirmedStarterCalendar({ ...base, hours }), error => error.message !== "getter executed");
});
