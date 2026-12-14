// Versioned suggestions only. No tenant authority, persistence, AI, or side effects.
import { validateService } from "./service-catalogue.mjs";

export const STARTER_VERSION = 1;
const PROFILES = Object.freeze({
  cleaning: [["Regular clean", 120], ["Deep clean", 180]],
  gardening: [["Garden maintenance", 60], ["Lawn mowing", 60]],
  trades: [["Site assessment", 60], ["General service visit", 60]],
  general: [["Standard service", 60]],
});

function fields(input, allowed) {
  if (!input || Object.getPrototypeOf(input) !== Object.prototype ||
      Reflect.ownKeys(input).some(key => typeof key !== "string" || !allowed.includes(key) ||
        !Object.hasOwn(Object.getOwnPropertyDescriptor(input, key), "value"))) {
    throw new TypeError("Invalid onboarding fields");
  }
}

export function suggestStarter(input) {
  fields(input, ["industry", "currency", "timezone"]);
  const { industry, currency, timezone } = input;
  if (typeof industry !== "string" || !Object.hasOwn(PROFILES, industry) ||
      typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency) ||
      typeof timezone !== "string" || !timezone || timezone.length > 100) {
    throw new TypeError("Choose industry, currency and timezone");
  }
  // Reject offset-only timezones and unknown identifiers; never guess from currency.
  if (!/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+)$/.test(timezone)) throw new TypeError("Invalid timezone");
  new Intl.DateTimeFormat("en", { timeZone: timezone });
  return {
    version: STARTER_VERSION,
    industry,
    currency,
    timezone,
    staffing: "solo",
    // Monday–Friday local wall-clock suggestions, not canonical calendar writes.
    hours: [1, 2, 3, 4, 5].map(day => ({ day, start: "09:00", end: "17:00" })),
    services: PROFILES[industry].map(([name, durationMinutes]) => ({ name, durationMinutes, currency, rateCents: null, pricingMode: null })),
    taxRegistration: null,
    externalConsent: null,
    requiresConfirmation: true,
  };
}

// An explicit owner-confirmed price (including an intentional zero) is required.
// Caller must still enforce company membership and use canonical service creation.
export function confirmedStarterService(input) {
  fields(input, ["name", "description", "pricingMode", "rateCents", "currency", "durationMinutes", "active"]);
  if (!Object.hasOwn(input, "rateCents") || !Object.hasOwn(input, "pricingMode")) {
    throw new TypeError("Confirm service pricing first");
  }
  return validateService(input);
}
