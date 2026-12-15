import type { WeeklyAvailability } from "../chatbot/bookings/types.ts";
export const STARTER_VERSION: 1;
export function suggestStarter(input: unknown): {
  version: 1; industry: string; currency: string; timezone: string; staffing: "solo";
  hours: {day: number; start: string; end: string}[];
  services: {name: string; durationMinutes: number; currency: string; rateCents: null; pricingMode: null}[];
  taxRegistration: null; externalConsent: null; requiresConfirmation: true;
};
export function confirmedStarterService(input: unknown): {
  name: string; description: string | null; pricingMode: "fixed" | "hourly"; rateCents: number;
  currency: string; durationMinutes: number; active: boolean;
};
export function confirmedStarterCalendar(input: unknown): {
  name: string; timezone: string; availability: WeeklyAvailability | null; buffer_minutes: number;
};
