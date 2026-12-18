import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { AuthStorage } from "@/lib/auth-storage";
import { TeamAuth } from "@/lib/team-auth";
import { IntelligenceHomeLink, IntelligenceNavigation } from "./IntelligenceNavigation";
import { checkedWorkspaceAuthorization, workspaceActorId } from "@/lib/workspace-company-request";
import { assistantReadPath, assistantQuestion, parseAssistantRead, draftContext, type DraftContext, type AssistantReadResult, type AssistantOverview } from "@/lib/assistant-read";

type CompanyList = { activeCompanyId: string | null; companies: Array<{ id: string; role: string | null }> };

function currentScope(companyId: string, actorId: string): boolean {
  try {
    checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(), companyId, actorId);
    return true;
  } catch { return false; }
}

function Overview({ facts }: { facts: AssistantOverview }) {
  return <div className="space-y-2"><p className="font-medium">Verified business counts</p><dl className="grid grid-cols-1 gap-2 sm:grid-cols-3"><div><dt>Customers</dt><dd className="font-semibold">{facts.customers}</dd></div><div><dt>Total jobs</dt><dd className="font-semibold">{facts.jobs}</dd></div><div><dt>Overdue invoices</dt><dd className="font-semibold">{facts.overdueInvoices}</dd></div></dl><p className="text-xs text-muted-foreground">Fresh separate reads, not a simultaneous snapshot.</p>{facts.recommendation === 'review_overdue' && <p>Review overdue invoices in your invoice workspace before contacting customers.</p>}</div>;
}
function ReadComposer({ companyId, actorId, administrator }: { companyId: string; actorId: string; administrator: boolean }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<AssistantReadResult | null>(null);
  const [prior, setPrior] = useState<DraftContext|null>(null);
  const scopeEpoch = useRef(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    const checkScope = () => {
      if (!currentScope(companyId, actorId)) {
        scopeEpoch.current++;
        setResult(null);
        setPrior(null);
        setText("");
        setError("Your company session changed. Reload the workspace.");
      }
    };
    window.addEventListener("storage", checkScope);
    window.addEventListener("focus", checkScope);
    return () => {
      active.current = false;
      window.removeEventListener("storage", checkScope);
      window.removeEventListener("focus", checkScope);
    };
  }, [companyId, actorId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    setError("");
    setResult(null);
    if (!currentScope(companyId, actorId)) {
      setError("Your company session changed. Reload the workspace.");
      return;
    }
    const epoch = scopeEpoch.current;
    pending.current = true;
    setBusy(true);
    try {
      const response = await apiRequest("POST", assistantReadPath, assistantQuestion(text,prior), { expectedCompanyId: companyId, expectedActorId: actorId });
      const answer = parseAssistantRead(await response.json());
      if (active.current && epoch === scopeEpoch.current && currentScope(companyId, actorId)) { setResult(answer); setPrior(draftContext(text,answer)); }
      else if (active.current) setError("Your company session changed. Reload the workspace.");
    } catch {
      if (active.current) { setPrior(null); setError("Assistant could not verify an answer. Check your access and try again."); }
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }

  const valid = currentScope(companyId, actorId);
  const examples = administrator ? ["Business overview", "Customer count", "Job count", "Overdue invoice count"] : ["Customer count"];
  return <Card className="space-y-3 p-4 md:p-6" data-testid="workspace-assistant-read">
    <div>
      <h2 className="text-lg font-semibold">Assistant</h2>
      <p className="text-sm text-muted-foreground">Ask for verified business counts, request a draft, rewrite or summary of text you supply, or ask any other question. On paid plans, drafts and answers to other questions use an AI provider that sees only what you type here, never your records; do not include private customer details. No changes are made to your records.</p>
      {administrator && <p className="text-sm text-muted-foreground">Business overview uses live records without AI. The optional paid AI business review shares only these three aggregate counts with the provider.</p>}
      {administrator && <p className="text-sm text-muted-foreground">With an active team coordinator, request a text draft using “Sales team: draft …”, “Operations team: draft …” or “Finance Administration team: draft …”. No team actions are performed.</p>}
    </div>
    <div className="flex flex-wrap gap-2">
      {examples.map(question => <Button key={question} type="button" size="sm" variant="outline" disabled={busy || !valid} onClick={() => { setText(question); setResult(null); setError(""); }}>{question}</Button>)}
    </div>
    {valid && prior && <div className="flex flex-wrap gap-2 items-center"><Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>{setText(prior.teamPrefix+'revise previous draft: ');setError('');}}>Refine previous draft</Button><Button type="button" variant="ghost" size="sm" disabled={busy} onClick={()=>{setPrior(null);setResult(null);setText('');}}>Clear context</Button><span className="text-xs text-muted-foreground">Only the last draft is retained on this screen. Refinement sends it to the paid AI provider.</span></div>}
    <form onSubmit={submit} className="space-y-2">
      <Label htmlFor="assistant-read-question">Ask your business</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Textarea id="assistant-read-question" rows={2} value={text} onChange={event => { setText(event.target.value); setResult(null); setError(""); }} maxLength={256} required disabled={busy || !valid} placeholder="How many customers do I have?" />
        <Button type="submit" disabled={busy || !valid || !text.trim()}>{busy ? "Checking…" : "Ask"}</Button>
      </div>
    </form>
    {valid && result?.kind === "answer" && <p role="status" className="rounded-md border p-3 text-sm">{result.text}</p>}
    {valid && (result?.kind === "overview" || result?.kind === "review") && <div role="status" className="rounded-md border p-3 text-sm space-y-3"><Overview facts={result.kind === "overview" ? result : result.overview} />{result.kind === "review" ? <div><p className="font-medium">AI suggestions — review before use</p><p className="whitespace-pre-wrap">{result.text}</p></div> : administrator && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => { setText("AI business review"); setResult(null); setError(""); }}>Prepare AI review request</Button>}</div>}
    {valid && result?.kind === "draft" && <div role="status" className="rounded-md border p-3 text-sm"><p className="font-medium">AI draft — review before use</p><p className="whitespace-pre-wrap">{result.text}</p></div>}
    {valid && result?.kind === "reply" && <div role="status" className="rounded-md border p-3 text-sm"><p className="font-medium">AI answer: general guidance, it can't see your records</p><p className="whitespace-pre-wrap">{result.text}</p></div>}
    {valid && result?.kind === "limit" && <p role="status" className="rounded-md border p-3 text-sm">Your business has used today's AI allowance. Verified counts and the business overview still work. AI answers come back when the daily allowance resets.</p>}
    {valid && result?.kind === "clarify" && <p role="status" className="rounded-md border p-3 text-sm">Which count do you need? {administrator ? "Choose customer count, job count or overdue invoice count above. Total invoice count is not supported." : "Choose customer count above. Other business counts require additional access."} No records were changed.</p>}
    {valid && result?.kind === "unsupported" && <p role="status" className="text-sm text-muted-foreground">This question isn't covered by the verified read tools, and AI answers aren't available for your business right now (they need a paid plan with AI set up). Try one of the suggested questions.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!valid && <p role="alert" className="text-sm text-destructive">Your company session changed. Reload the workspace.</p>}
  </Card>;
}

export function AssistantReadPanel({ workspace = false }: { workspace?: boolean } = {}) {
  const companies = useQuery({
    queryKey: ["/api/auth/companies"],
    queryFn: async () => (await apiRequest("GET", "/api/auth/companies")).json() as Promise<CompanyList>,
    retry: false,
    refetchOnMount: "always",
  });
  if (workspace && (!AuthStorage.getToken() || TeamAuth.isAuthenticated() || AuthStorage.isSessionTimedOut())) return <p role="alert">A verified native company session is required.</p>;
  if (companies.isPending || (workspace && (companies.isFetching || !companies.isFetchedAfterMount) && !companies.isError)) return workspace ? <p role="status">Checking company access…</p> : null;
  if (companies.isError) return workspace ? <div className="space-y-2"><p role="alert">Company access could not be verified.</p><Button onClick={() => void companies.refetch()}>Try again</Button></div> : null;
  const company = companies.data?.companies.find(item => item.id === companies.data.activeCompanyId);
  if (!company || !["owner", "admin", "member"].includes(company.role ?? "")) return workspace ? <p role="alert">Select a company with active membership.</p> : null;
  let actor: string;
  try { actor = workspaceActorId(AuthStorage.getAuthHeader(), company.id); }
  catch { return workspace ? <p role="alert">Your company session changed. Reload the workspace.</p> : null; }
  const composer = <ReadComposer key={company.id + ":" + actor + ":" + company.role} companyId={company.id} actorId={actor} administrator={company.role === "owner" || company.role === "admin"} />;
  if (workspace) return <div className="space-y-5"><IntelligenceNavigation role={company.role ?? ""}/><section id="intelligence-assistant" aria-label="Ask Assistant">{composer}</section></div>;
  return <div className="space-y-2">{AuthStorage.getToken() && !TeamAuth.isAuthenticated() && !AuthStorage.isSessionTimedOut() && <IntelligenceHomeLink/>}{composer}</div>;
}

export function IntelligenceWorkspace() {
  return <AssistantReadPanel workspace />;
}
