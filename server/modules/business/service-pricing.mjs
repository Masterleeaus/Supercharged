// Original target implementation, guided by Scheduled source map #642 and Sorted #629.
// This pure function has no persistence or authorization authority. The caller must
// load the active service through the restricted tenant transaction before use.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CENTS = 2147483647;

function integer(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError("Invalid " + label);
  }
  return value;
}

/**
 * Snapshot a server-loaded catalogue record. No client price, currency or tax
 * is accepted. Amounts are integer minor units; hourly prices are rounded
 * half-up to the nearest minor unit. This is a pre-tax subtotal only.
 * Persist the snapshot with the booking/quote rather than repricing on replay.
 */
export function snapshotServicePrice(companyId, service, durationMinutes) {
  if (typeof companyId !== "string" || !UUID.test(companyId) ||
      !service || service.companyId !== companyId || service.active !== true ||
      typeof service.id !== "string" || !UUID.test(service.id)) {
    throw new Error("Service unavailable");
  }
  const rateCents = integer(service.rateCents, 0, MAX_CENTS, "rate");
  const duration = integer(durationMinutes, 5, 480, "duration");
  if (typeof service.currency !== "string" || !/^[A-Z]{3}$/.test(service.currency)) {
    throw new RangeError("Invalid currency");
  }
  if (service.pricingMode !== "fixed" && service.pricingMode !== "hourly") {
    throw new RangeError("Invalid pricing mode");
  }
  const subtotal = service.pricingMode === "fixed"
    ? BigInt(rateCents)
    : (BigInt(rateCents) * BigInt(duration) + 30n) / 60n;
  if (subtotal > BigInt(MAX_CENTS)) throw new RangeError("Price exceeds supported range");
  return Object.freeze({
    serviceId: service.id, pricingMode: service.pricingMode,
    rateCents, currency: service.currency, durationMinutes: duration,
    subtotalCents: Number(subtotal),
  });
}
