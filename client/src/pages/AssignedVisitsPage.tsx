import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AuthStorage } from "@/lib/auth-storage";
import { apiRequest } from "@/lib/queryClient";
import { checkedWorkspaceAuthorization, workspaceActorId } from "@/lib/workspace-company-request";

type Scope = { companyId: string; actorId: string };
type Visit = { id: string; companyId: string; assignedUserId: string; title: string; status: string; jobStatus: string; scheduledStart: string; scheduledEnd: string; arrivedAt: string | null; completedAt: string | null };
type Page = { companyId: string; actorId: string; rows: Visit[]; offset: number; hasMore: boolean };
function scope(): Scope | null {
  try {
    const header = AuthStorage.getAuthHeader();
    if (!header || AuthStorage.isSessionTimedOut()) return null;
    const part = header.split(".")[1];
    const claims = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    if (typeof claims.companyId !== "string") return null;
    return { companyId: claims.companyId, actorId: workspaceActorId(header, claims.companyId) };
  } catch { return null; }
}
const scopeKey = (s: Scope | null) => s ? s.companyId + ":" + s.actorId : "";
const displayTime = (value: string | null) => value ? new Date(value).toLocaleString() : "—";
function ScopedVisits({ companyId, actorId }: Scope) {
  const [offset, setOffset] = useState(0), [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState<Page | null>(null), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setPage(null); setError(null);
    const authorize = () => checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(), companyId, actorId);
    void (async () => {
      try {
        authorize();
        const response = await apiRequest("GET", "/api/desk/business/my-visits?offset=" + offset, undefined, { expectedCompanyId: companyId, expectedActorId: actorId });
        const result = await response.json();
        authorize();
        const data = result.data as Page;
        if (!data || data.companyId !== companyId || data.actorId !== actorId || data.offset !== offset || !Array.isArray(data.rows) || data.rows.length > 100 || typeof data.hasMore !== "boolean" || data.rows.some(row => row.companyId !== companyId || row.assignedUserId !== actorId)) throw Error("Visit scope could not be verified.");
        if (active) setPage(data);
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Assigned visits unavailable."); }
    })();
    const invalidate = () => { if (active) { setPage(null); setRefresh(n => n + 1); } };
    window.addEventListener("focus", invalidate);
    const poll = window.setInterval(invalidate, 30000);
    return () => { active = false; window.removeEventListener("focus", invalidate); window.clearInterval(poll); };
  }, [companyId, actorId, offset, refresh]);
  if (scopeKey(scope()) !== scopeKey({ companyId, actorId })) return null;
  const current = page?.offset === offset ? page : null;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2"><Button variant="outline" onClick={() => { setPage(null); setRefresh(n => n + 1); }}>Refresh visits</Button>
      <Button variant="outline" disabled={offset === 0} onClick={() => setOffset(n => Math.max(0,n-100))}>Previous</Button>
      <Button variant="outline" disabled={!current?.hasMore} onClick={() => setOffset(n => n+100)}>Next</Button></div>
    {error ? <p role="alert" className="text-destructive">{error}</p> : !current ? <p role="status">Checking current assignments…</p> : current.rows.length === 0 ? <p>No assigned visits on this page.</p> : current.rows.map(row => <Card key={row.id} className="space-y-2 p-4">
      <h2 className="font-semibold break-words">{row.title}</h2>
      <p className="text-sm">Visit: {row.status.replaceAll("_"," ")} · Job: {row.jobStatus.replaceAll("_"," ")}</p>
      <p className="text-sm">{displayTime(row.scheduledStart)} – {displayTime(row.scheduledEnd)}</p>
      {row.arrivedAt && <p className="text-sm">Arrival: {displayTime(row.arrivedAt)}</p>}
      {row.completedAt && <p className="text-sm">Completion: {displayTime(row.completedAt)}</p>}
    </Card>)}
  </div>;
}
export default function AssignedVisitsPage() {
  const [current, setCurrent] = useState(scope);
  useEffect(() => {
    const update = () => { const next = scope(); setCurrent(old => scopeKey(old) === scopeKey(next) ? old : next); };
    window.addEventListener("storage", update); window.addEventListener("focus", update);
    const timer = window.setInterval(update,1000);
    return () => { window.removeEventListener("storage", update); window.removeEventListener("focus", update); window.clearInterval(timer); };
  }, []);
  return <div className="mx-auto max-w-3xl space-y-4">
    <h1 className="text-2xl font-semibold">My visits</h1>
    <p className="text-sm text-muted-foreground">Only your current company assignments are displayed. Contact your administrator to change visit status or record completion.</p>
    {current && scopeKey(current) === scopeKey(scope()) ? <ScopedVisits key={scopeKey(current)} {...current}/> : <p role="status">Select a company and sign in to view assignments.</p>}
  </div>;
}
