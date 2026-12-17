// Presentation only. Canonical services and calendar records decide readiness.
export type SetupStep = "service" | "calendar" | "review";
export function setupProgress(serviceReady: boolean, calendarReady: boolean) {
  const step: SetupStep = !serviceReady ? "service" : !calendarReady ? "calendar" : "review";
  return { step, saved: Number(serviceReady) + Number(calendarReady), steps: [
    { id: "service", label: "Services", done: serviceReady },
    { id: "calendar", label: "Business hours", done: calendarReady },
    { id: "review", label: "Optional review", done: false },
  ] as const };
}
export function setupPreferenceKey(companyId: string, actorId: string) {
  if (!companyId || !actorId) throw Error("Setup preference requires a company and user.");
  return "supercharged:setup-review-hidden:v1:" + encodeURIComponent(companyId) + ":" + encodeURIComponent(actorId);
}
type PreferenceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export function setupReviewHidden(storage: PreferenceStorage | null, key: string) {
  try { return storage?.getItem(key) === "1"; } catch { return false; }
}
export function saveSetupReviewPreference(storage: PreferenceStorage | null, key: string, hidden: boolean) {
  try { if (hidden) storage?.setItem(key, "1"); else storage?.removeItem(key); } catch { /* preference is optional */ }
}
export function showSetupEntry(serviceReady: boolean, calendarReady: boolean, reviewHidden: boolean) {
  return !serviceReady || !calendarReady || !reviewHidden;
}
