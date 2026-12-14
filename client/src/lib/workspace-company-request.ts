// Client-side stale-form guard only. Server JWT verification and membership
// remain authoritative. Check the exact bearer that will go on the request.
export function checkedWorkspaceAuthorization(
  authorization: string | null | undefined,
  expectedCompanyId: string,
): string {
  if (authorization && expectedCompanyId) {
    try {
      const match = /^Bearer [A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+$/i.exec(authorization);
      if (match) {
        const payload: unknown = JSON.parse(atob(match[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (payload && typeof payload === "object" && "companyId" in payload && payload.companyId === expectedCompanyId) {
          return authorization;
        }
      }
    } catch {
      // Treat an unreadable claim the same as a missing or different company.
    }
  }
  throw new Error("Your company session changed. Reload the workspace before saving.");
}
