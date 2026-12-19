// Versioned suggestions only. No tenant authority, persistence, AI, or side effects.
import { validateService } from "./service-catalogue.mjs";
import { validateCalendarInput } from "../chatbot/bookings/validation.ts";

export const STARTER_VERSION = 1;
const PROFILES = Object.freeze({
  // #1118: adapt the bond_end_of_lease and commercial_clean variants from the native Field donor
  // catalogue (e74cfa4523de1fc33fa7c7b867cc90accecc2923). These are editable base-duration
  // suggestions only, not verified production rates or staffing/dispatch commitments.
  cleaning: [["Regular clean", 120], ["Deep clean", 180], ["End-of-lease / bond clean", 480], ["Commercial clean", 240]],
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
  if (!/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(timezone)) throw new TypeError("Invalid timezone");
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

// Explicitly reviewed ISO weekday numbers (Monday=1, Sunday=7). Unlisted days
// are closed. Return the existing booking service's request shape, not a write.
// The mounted caller must authorize the owner and provision idempotently.
const ISO_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
export function confirmedStarterCalendar(input) {
  fields(input, ["version", "name", "timezone", "hours", "bufferMinutes"]);
  const { version, name, timezone, hours, bufferMinutes } = input;
  if (version !== STARTER_VERSION || !Array.isArray(hours) || hours.length > 7 ||
      !Number.isSafeInteger(bufferMinutes) ||
      typeof timezone !== "string" || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(timezone)) {
    throw new TypeError("Confirm starter version, timezone, hours and buffer");
  }
  const availability = {};
  for (let i = 0; i < hours.length; i++) {
    const entry = Object.getOwnPropertyDescriptor(hours, String(i));
    if (!entry || !Object.hasOwn(entry, "value")) throw new TypeError("Invalid working hours");
    const row = entry.value;
    fields(row, ["day", "start", "end"]);
    if (!Number.isInteger(row.day) || row.day < 1 || row.day > 7) throw new TypeError("Invalid weekday");
    const day = ISO_DAYS[row.day - 1];
    if (Object.hasOwn(availability, day)) throw new TypeError("Duplicate weekday");
    availability[day] = { enabled: true, start: row.start, end: row.end };
  }
  const validated = validateCalendarInput({ name, timezone, availability, buffer_minutes: bufferMinutes });
  return { name: validated.name, timezone: validated.timezone, availability: validated.availability, buffer_minutes: validated.bufferMinutes };
}
