/**
 * Booking price from the service catalogue (#630). The price is always worked out here, from the business_services
 * row, and never taken from the caller.
 *   - fixed: the service's rate. The booking must last exactly the service's duration.
 *   - hourly: rate per hour times the booking's length, rounded to the nearest cent (half up).
 * The result must fit the booking price check (0 to 100,000,000 cents).
 */
import { ChatbotError } from "../chatbot-scope.ts";
import type { CatalogueService } from "./types.ts";

export const MAX_BOOKING_PRICE_CENTS = 100_000_000;

export interface BookingPrice {
  priceCents: number;
  currency: string;
}

export function priceForBooking(service: CatalogueService, startsAt: Date, endsAt: Date): BookingPrice {
  if (!service.active) throw new ChatbotError("That service is not available for booking", 422);
  const ms = endsAt.getTime() - startsAt.getTime();
  if (ms <= 0 || ms % 60_000 !== 0) throw new ChatbotError("Booking length must be whole minutes", 422);
  const minutes = ms / 60_000;
  let priceCents: number;
  if (service.pricingMode === "fixed") {
    if (minutes !== service.durationMinutes) {
      throw new ChatbotError(`This service takes ${service.durationMinutes} minutes, so the booking must be that long`, 422);
    }
    priceCents = service.rateCents;
  } else if (service.pricingMode === "hourly") {
    priceCents = Math.floor((service.rateCents * minutes + 30) / 60);
  } else {
    throw new ChatbotError("That service has an unknown pricing mode", 422);
  }
  if (!Number.isSafeInteger(priceCents) || priceCents < 0 || priceCents > MAX_BOOKING_PRICE_CENTS) {
    throw new ChatbotError("The price for this booking is out of range", 422);
  }
  if (!/^[A-Z]{3}$/.test(service.currency)) throw new ChatbotError("That service has an invalid currency", 422);
  return { priceCents, currency: service.currency };
}
