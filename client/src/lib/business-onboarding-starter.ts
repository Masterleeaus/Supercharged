import { emptyService, type ServiceFields } from "./business-service-form.ts";
import { initialCalendarDefaults, type CalendarDraft } from "./initial-calendar-draft.ts";

export const starterIndustries = ["cleaning", "gardening", "trades", "general"] as const;
export type StarterIndustry = typeof starterIndustries[number];
export type StarterSelection = { industry: StarterIndustry; currency: string; timezone: string };
export function starterPath(selection: StarterSelection): string {
  if (!starterIndustries.includes(selection.industry) || !/^[A-Z]{3}$/.test(selection.currency) ||
      !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(selection.timezone) || selection.timezone.length > 100) {
    throw new Error("Choose an industry, currency and timezone.");
  }
  new Intl.DateTimeFormat("en", { timeZone: selection.timezone });
  return "/api/desk/business/onboarding/starter?" + new URLSearchParams(selection).toString();
}
export function starterServiceFields(response: unknown, selection: StarterSelection): ServiceFields[] {
  if (!response || typeof response !== "object") throw new Error("Invalid starter proposal.");
  const plan = (response as { data?: Record<string, unknown> }).data;
  if (!plan || plan.version !== 1 || plan.industry !== selection.industry || plan.currency !== selection.currency ||
      plan.timezone !== selection.timezone || plan.requiresConfirmation !== true ||
      plan.taxRegistration !== null || plan.externalConsent !== null || !Array.isArray(plan.services) ||
      plan.services.length < 1 || plan.services.length > 20) throw new Error("Invalid starter proposal.");
  return plan.services.map(service => {
    if (!service || typeof service.name !== "string" || !service.name.trim() || service.name.length > 200 ||
        service.currency !== selection.currency || service.rateCents !== null || service.pricingMode !== null ||
        !Number.isSafeInteger(service.durationMinutes) || service.durationMinutes < 5 || service.durationMinutes > 480) {
      throw new Error("Invalid suggested service.");
    }
    return { ...emptyService(), name: service.name, currency: selection.currency, duration: String(service.durationMinutes), rate: "" };
  });
}

// Derive first-setup progress only from successfully read canonical records.
// An unknown response is not an empty business; never offer provisioning then.
export function firstSetupStep(activeServiceCount: number | null, calendarCount: number | null): "checking" | "service" | "calendar" | "ready" {
  if (activeServiceCount === null || calendarCount === null) return "checking";
  if (!Number.isSafeInteger(activeServiceCount) || activeServiceCount < 0 || !Number.isSafeInteger(calendarCount) || calendarCount < 0) throw new Error("Invalid setup state.");
  if (!activeServiceCount) return "service";
  if (!calendarCount) return "calendar";
  return "ready";
}

// Carry verified starter working hours forward as editable suggestions, never consent.
export function starterCalendarDraft(response:unknown,selection:StarterSelection):CalendarDraft {
  starterServiceFields(response,selection);starterPath(selection);
  const plan=(response as {data:Record<string,unknown>}).data;
  if(plan.staffing!=="solo"||!Array.isArray(plan.hours)||plan.hours.length>7||selection.timezone.length>64)throw Error("Invalid starter calendar.");
  const draft=initialCalendarDefaults(selection.timezone);
  draft.hours.forEach(row=>{row.enabled=false;});
  const seen=new Set<number>(),clock=/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
  for(const row of plan.hours){
    if(!row||typeof row!=="object"||Object.keys(row).length!==3||!Number.isInteger(row.day)||row.day<1||row.day>7||seen.has(row.day)||typeof row.start!=="string"||typeof row.end!=="string"||!clock.test(row.start)||!clock.test(row.end)||row.start>=row.end)throw Error("Invalid starter working hours.");
    seen.add(row.day);draft.hours[row.day-1]={day:row.day,enabled:true,start:row.start,end:row.end};
  }
  return draft;
}
