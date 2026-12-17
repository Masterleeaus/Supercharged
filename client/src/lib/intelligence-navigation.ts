// Describes existing native surfaces, not a subscription or activation grant.
export const intelligencePath = "/app/intelligence";
export const intelligenceSurfaces = [
  { id: "tasks", title: "Smart Tasks", level: "Free", description: "Configure routine business outcomes, review conditions and inspect run history.", href: "/app/settings?tab=smart-tasks", action: "Manage Smart Tasks", manager: true },
  { id: "assistant", title: "Assistant", level: "Tier 1", description: "Ask for verified business facts. Paid drafting and refinement require available plan access.", href: intelligencePath, action: "Ask Assistant", manager: false },
  { id: "teams", title: "Agent Teams", level: "Tier 2", description: "Review Sales, Operations and Finance Administration coordinators, hierarchy and tasks.", href: "/app/workforce/roster", action: "Manage Agent Teams", manager: true },
] as const;
export function intelligenceNavigation(role: unknown) {
  const manager = role === "owner" || role === "admin";
  if (!manager && role !== "member") return [];
  return intelligenceSurfaces.filter(surface => manager || !surface.manager);
}
