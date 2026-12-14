/**
 * Strict wall-clock resolution for booking start times (#630).
 *
 * Behaviour taken from Scheduled's booking sidecar (BookingTimeZonePolicy, BookingLocalTimeResolution;
 * Masterleeaus/Scheduled d0e1539, MIT, Titan Zero). Rewritten here; no donor code is copied.
 *
 * zonedWallTimeToInstant() in availability.ts is lenient: a time inside a DST gap snaps to a neighbour,
 * which is right for working-hours windows. A customer's chosen start must not be guessed, so this
 * module refuses a local time that does not exist (spring forward) or that happens twice (fall back).
 */
import { isValidTimezone, offsetAt, wallPartsOf } from "./availability.ts";
import { BookingValidationError } from "./validation.ts";

const HOUR_MS = 3_600_000;

export type LocalTimeResolution =
  | { kind: "exact"; instant: Date }
  | { kind: "nonexistent" }
  | { kind: "ambiguous"; earlier: Date; later: Date };

/** Fixed-offset names ("UTC+10", "GMT-5", "+10:00", "Etc/GMT-10") are refused: use a place-based IANA zone. */
export function isPlaceTimezone(value: string): boolean {
  if (typeof value !== "string" || value.length === 0 || value.length > 64) return false;
  if (/^(?:UTC|GMT)?\s*[+-]\d/i.test(value)) return false;
  if (/^Etc\//i.test(value)) return false;
  if (value === "UTC" || value === "GMT" || value === "Z") return true;
  if (!value.includes("/")) return false;
  return isValidTimezone(value);
}

function sameWall(instant: number, timezone: string, y: number, mo: number, d: number, h: number, mi: number): boolean {
  const w = wallPartsOf(new Date(instant), timezone);
  return w.year === y && w.month === mo && w.day === d && w.hour === h && w.minute === mi;
}

/** Every instant whose local wall time in the zone is exactly y-mo-d h:mi. */
export function resolveLocalTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): LocalTimeResolution {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const offsets = new Set<number>();
  // Offsets either side of the wall time cover any single DST change on that day.
  for (const probe of [guess - 26 * HOUR_MS, guess, guess + 26 * HOUR_MS]) {
    offsets.add(offsetAt(new Date(probe), timezone));
  }
  const matches = [...new Set([...offsets].map((o) => guess - o))]
    .filter((t) => sameWall(t, timezone, year, month, day, hour, minute))
    .sort((a, b) => a - b);
  if (matches.length === 0) return { kind: "nonexistent" };
  if (matches.length === 1) return { kind: "exact", instant: new Date(matches[0]) };
  return { kind: "ambiguous", earlier: new Date(matches[0]), later: new Date(matches[matches.length - 1]) };
}

/**
 * Parses a local start ("YYYY-MM-DDTHH:MM", no offset) in a place-based IANA zone and returns the one
 * instant it names. Throws a 422 BookingValidationError for a bad zone, a bad format, a time that does
 * not exist or a time that happens twice.
 */
export function resolveLocalStart(local: string, timezone: string): Date {
  if (!isPlaceTimezone(timezone)) {
    throw new BookingValidationError(["timezone must be a place-based IANA name such as Australia/Melbourne"]);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(typeof local === "string" ? local : "");
  if (!match) {
    throw new BookingValidationError(["start must be a local time like 2026-12-14T09:30, without an offset"]);
  }
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    throw new BookingValidationError(["start is not a real calendar date"]);
  }
  const resolved = resolveLocalTime(year, month, day, hour, minute, timezone);
  if (resolved.kind === "nonexistent") {
    throw new BookingValidationError([`${local} does not exist in ${timezone} because of a daylight saving change`]);
  }
  if (resolved.kind === "ambiguous") {
    throw new BookingValidationError([`${local} happens twice in ${timezone} because of a daylight saving change`]);
  }
  return resolved.instant;
}
