// Pure first-run plan: 2-3 business screens with editable, provisional defaults.
// No network, storage, AI or provider calls. Callers still save through the
// existing canonical service and calendar forms after the owner confirms.
import { starterCalendarDraft, starterPath, starterServiceFields, type StarterSelection } from "./business-onboarding-starter.ts";
import type { ServiceFields } from "./business-service-form.ts";
import type { CalendarDraft } from "./initial-calendar-draft.ts";

export const firstRunScreens = ["identity", "services-hours", "review"] as const;
export type FirstRunScreen = typeof firstRunScreens[number];

export type FirstRunDraft = {
  selection: StarterSelection;
  screens: readonly FirstRunScreen[];
  services: ServiceFields[];
  calendar: CalendarDraft;
  // Owner-visible policy: nothing is connected, priced, or sent by this plan.
  mandatoryIntegrations: [];
  aiKeyRequired: false;
};

// Screen 1 collects only what cannot be inferred safely; the starter request is
// validated up front so an invalid selection never reaches a screen.
export function firstRunRequest(selection: StarterSelection): string {
  return starterPath(selection);
}

// Build editable defaults from a server starter proposal that matches the selection.
export function firstRunDraft(response: unknown, selection: StarterSelection): FirstRunDraft {
  return {
    selection: { ...selection },
    screens: firstRunScreens,
    services: starterServiceFields(response, selection),
    calendar: starterCalendarDraft(response, selection),
    mandatoryIntegrations: [],
    aiKeyRequired: false,
  };
}

// Plain-language blockers for the review screen. Empty array means the owner may save.
// Suggested prices are never inferred, so every service needs an explicit rate.
export function firstRunBlockers(draft: FirstRunDraft): string[] {
  const blockers: string[] = [];
  if (!draft.services.length) blockers.push("Add at least one service.");
  for (const service of draft.services) {
    if (!service.name.trim()) blockers.push("Every service needs a name.");
    else if (!service.rate.trim()) blockers.push(`Confirm a price for ${service.name}.`);
  }
  const open = draft.calendar.hours.filter(row => row.enabled);
  if (!open.length) blockers.push("Choose at least one working day.");
  for (const row of open) {
    if (!row.start || !row.end || row.start >= row.end) blockers.push(`Check working hours for day ${row.day}.`);
  }
  return blockers;
}
