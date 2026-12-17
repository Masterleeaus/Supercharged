import { useState } from "react";
import { AuthStorage } from "@/lib/auth-storage";
import { checkedWorkspaceAuthorization } from "@/lib/workspace-company-request";
import { useRosterScope } from "@/pages/workforce/Roster";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Copy, Loader2, Plus, RefreshCw, Unplug } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

/**
 * Settings > Front Desk: connect Titan Zero Front Desk WordPress sites to this company.
 * Admin only (the API answers 403 to anyone else). Uses /api/front-desk/connections
 * (server/routes/core/front-desk-routes.ts). The site secret is shown once, when the connection is made.
 */
const PATH = "/api/front-desk/connections";

type Connection = {
  id: string;
  label: string;
  status: "pending" | "active" | "revoked";
  siteId: string | null;
  createdAt: string;
  pairedAt: string | null;
  lastUsedAt: string | null;
  pairingExpiresAt: string | null;
};
type ListAnswer = { connections: Connection[]; pairingEndpoint: string; featureEndpoint: string };
type Shown = { id: string; label?: string; pairingCode: string; pairingExpiresAt: string; wpConfig?: string; featureEndpoint?: string };

type Scope = {companyId:string;actorId:string};
function verifyScope(scope:Scope) { checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),scope.companyId,scope.actorId); }
async function readJson<T>(method: string, url: string, scope:Scope, body?: unknown): Promise<T> {
  verifyScope(scope);
  const res = await apiRequest(method, url, body, {expectedCompanyId:scope.companyId,expectedActorId:scope.actorId});
  const data = (await res.json()) as T;
  verifyScope(scope);
  return data;
}

function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString() : "";
}

function CopyBlock({ text, testId }: { text: string; testId: string }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: t("settings.frontDesk.copied", "Copied") });
    } catch {
      toast({ title: t("settings.frontDesk.copyFailed", "Couldn't copy. Select the text and copy it by hand."), variant: "destructive" });
    }
  };
  return (
    <div className="flex items-start gap-2">
      <pre className="flex-1 overflow-x-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap break-all" data-testid={testId}>{text}</pre>
      <Button type="button" size="icon" variant="outline" onClick={copy} aria-label={t("settings.frontDesk.copy", "Copy")}>
        <Copy className="h-4 w-4" />
      </Button>
    </div>
  );
}

type PaidGrant = { assistant: boolean; team: boolean; revision:string;pairedAt:string };
type GrantChange = Omit<PaidGrant,"pairedAt">;
function verifyGrant(value:PaidGrant,connection:Connection):PaidGrant {
  if(!value || typeof value.assistant!=="boolean" || typeof value.team!=="boolean" ||
    typeof value.revision!=="string" || !/^-?\d{1,16}(?:\.\d{1,6})?:(?:none|-?\d{1,16}(?:\.\d{1,6})?)$/.test(value.revision) ||
    !connection.pairedAt || value.pairedAt!==connection.pairedAt) throw new Error("Site pairing changed. Refresh the connected sites.");
  return value;
}
function PaidSitePermissions({ connection,scope }: { connection: Connection;scope:Scope }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const url = `${PATH}/${connection.id}/paid-grant`;
  const key=[PATH,scope.companyId,scope.actorId,connection.id,"paid-grant",connection.pairedAt];
  const grant = useQuery<PaidGrant>({
    queryKey: key, queryFn: async () => verifyGrant((await readJson<{ grant: PaidGrant }>("GET", url,scope)).grant,connection),
    staleTime:0,gcTime:0,retry:false,refetchOnMount:"always",refetchOnWindowFocus:true,
  });
  const save = useMutation({
    mutationFn: async (value: GrantChange) => verifyGrant((await readJson<{grant:PaidGrant}>("PUT",url,scope,value)).grant,connection),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [PATH,scope.companyId,scope.actorId] });
      toast({ title: t("settings.frontDesk.grantSaved", "Site permissions saved") });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: [PATH,scope.companyId,scope.actorId] });
      toast({ title: t("settings.frontDesk.grantFailed", "Could not save site permissions"), variant: "destructive" });
    },
  });
  const value = grant.isFetchedAfterMount && !grant.isError ? grant.data : undefined;
  return (
    <div className="basis-full rounded-md bg-muted/40 p-3 space-y-2" data-testid={`front-desk-paid-grant-${connection.id}`}>
      <div className="text-sm font-medium">{t("settings.frontDesk.paidGrant", "Hosted AI permissions")}</div>
      <p className="text-xs text-muted-foreground">{t("settings.frontDesk.paidGrantDescription", "Authorise this site separately for Assistant drafts and Team runs. A paid plan, site consent and available hosted runtime are still required. Re-pairing clears these permissions.")}</p>
      {grant.isLoading && <p className="text-xs text-muted-foreground">{t("settings.frontDesk.grantLoading", "Checking permissions…")}</p>}
      {grant.isError && <p className="text-xs text-destructive">{t("settings.frontDesk.grantUnavailable", "Permissions unavailable. No grant is assumed.")}</p>}
      {value && !grant.isError && (
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={value.assistant} disabled={save.isPending || grant.isFetching}
              onChange={(e) => save.mutate({ revision:value.revision,team:value.team,assistant:e.target.checked })} />
            {t("settings.frontDesk.assistantGrant", "Assistant")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={value.team} disabled={save.isPending || grant.isFetching}
              onChange={(e) => save.mutate({ revision:value.revision,assistant:value.assistant,team:e.target.checked })} />
            {t("settings.frontDesk.teamGrant", "Agent Teams")}
          </label>
        </div>
      )}
    </div>
  );
}

export function FrontDeskConnections() {
  const scope=useRosterScope();
  if(scope.loading&&!scope.valid)return <p role="status">Checking company access…</p>;
  if(!scope.valid)return <p role="alert">Select a verified owner or administrator company session.</p>;
  return <ScopedFrontDeskConnections key={`${scope.companyId}:${scope.actorId}`} scope={scope}/>;
}
function ScopedFrontDeskConnections({scope}:{scope:Scope}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [label, setLabel] = useState("");
  const [shown, setShown] = useState<Shown | null>(null);

  const key=[PATH,scope.companyId,scope.actorId];
  const list = useQuery<ListAnswer>({ queryKey:key, queryFn: () => readJson<ListAnswer>("GET", PATH,scope),staleTime:0,gcTime:0,retry:false,refetchOnMount:"always",refetchOnWindowFocus:true });
  const refresh = () => queryClient.invalidateQueries({ queryKey:key });
  const failed = () =>
    toast({ title: t("settings.frontDesk.failed", "That didn't work"), description: t("settings.frontDesk.failedBody", "Please try again in a moment."), variant: "destructive" });

  const create = useMutation({
    mutationFn: () => readJson<Shown>("POST", PATH,scope, { label: label.trim() }),
    onSuccess: (answer) => { setShown(answer); setLabel(""); refresh(); },
    onError: failed,
  });
  const newCode = useMutation({
    mutationFn: (c: Connection) =>
      readJson<{ pairingCode: string; pairingExpiresAt: string }>("POST", `${PATH}/${c.id}/pairing-code`,scope).then((a) => ({ ...a, id: c.id, label: c.label })),
    onSuccess: (answer) => { setShown(answer); refresh(); },
    onError: failed,
  });
  const revoke = useMutation({
    mutationFn: (c: Connection) => readJson<{ revoked: boolean }>("DELETE", `${PATH}/${c.id}`,scope),
    onSuccess: () => { setShown(null); refresh(); },
    onError: failed,
  });

  const disconnect = (c: Connection) => {
    const name = c.label || c.siteId || t("settings.frontDesk.thisSite", "this site");
    if (window.confirm(t("settings.frontDesk.confirmDisconnect", "Disconnect {{name}}? Its Front Desk AI requests will be refused straight away.", { name }))) revoke.mutate(c);
  };

  const connections = (list.isFetchedAfterMount&&!list.isError?list.data?.connections??[]:[]).filter((c) => c.status !== "revoked");
  const featureEndpoint = shown?.featureEndpoint ?? list.data?.featureEndpoint;

  return (
    <div className="space-y-6">
      <Card className="p-6 space-y-4">
        <div>
          <h3 className="text-lg font-semibold">{t("settings.frontDesk.title", "Titan Zero Front Desk")}</h3>
          <p className="text-sm text-muted-foreground">
            {t("settings.frontDesk.description", "Connect a WordPress site running the Front Desk plugin so it can use Supercharged for its AI answers.")}
          </p>
        </div>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); create.mutate(); }}
        >
          <div className="flex-1 min-w-[220px] space-y-2">
            <Label htmlFor="front-desk-label">{t("settings.frontDesk.siteName", "Site name")}</Label>
            <Input id="front-desk-label" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)}
              placeholder={t("settings.frontDesk.siteNamePlaceholder", "For example: Main website")} data-testid="input-front-desk-label" />
          </div>
          <Button type="submit" disabled={create.isPending} data-testid="button-front-desk-connect">
            {create.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Plus className="h-4 w-4 mr-2" />}
            {t("settings.frontDesk.connect", "Connect a site")}
          </Button>
        </form>
      </Card>

      {shown && (
        <Card className="p-6 space-y-4 border-primary" data-testid="card-front-desk-setup">
          <h3 className="text-lg font-semibold">{t("settings.frontDesk.setupTitle", "Finish on the WordPress site")}</h3>
          {shown.wpConfig && (
            <div className="space-y-2">
              <p className="text-sm">
                {t("settings.frontDesk.step1", "1. Add these two lines to the site's wp-config.php. The secret is shown only now.")}
              </p>
              <CopyBlock text={shown.wpConfig} testId="text-front-desk-wpconfig" />
            </div>
          )}
          {featureEndpoint && (
            <p className="text-sm text-muted-foreground">
              {t("settings.frontDesk.featureHostBeforePairing", "Before entering the pairing code, check that the plugin trusts the exact host {{host}}. If it is not already allowed, add that host with the tzsem_ai_feature_hosts filter. Do not use a wildcard.", { host: new URL(featureEndpoint, window.location.origin).hostname })}
            </p>
          )}
          <div className="space-y-2">
            <p className="text-sm">
              {shown.wpConfig
                ? t("settings.frontDesk.step2", "2. In WordPress, open Front Desk > AI Services and enter this pairing code before {{time}}.", { time: when(shown.pairingExpiresAt) })
                : t("settings.frontDesk.newCode", "Enter this pairing code under Front Desk > AI Services before {{time}}.", { time: when(shown.pairingExpiresAt) })}
            </p>
            <CopyBlock text={shown.pairingCode} testId="text-front-desk-code" />
          </div>
          <Button variant="outline" onClick={() => setShown(null)} data-testid="button-front-desk-done">
            {t("settings.frontDesk.done", "Done")}
          </Button>
        </Card>
      )}

      <Card className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">{t("settings.frontDesk.sites", "Connected sites")}</h3>
          <Button size="icon" variant="ghost" onClick={refresh} aria-label={t("settings.frontDesk.refresh", "Refresh")}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
        {list.isLoading && <Loader2 className="h-5 w-5 animate-spin" />}
        {list.isError && (
          <p className="text-sm text-destructive">{t("settings.frontDesk.loadFailed", "Couldn't load the connected sites.")}</p>
        )}
        {!list.isLoading && !list.isError && connections.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("settings.frontDesk.none", "No sites connected yet.")}</p>
        )}
        <ul className="divide-y">
          {connections.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 py-3" data-testid={`row-front-desk-${c.id}`}>
              <div className="flex-1 min-w-[200px]">
                <div className="font-medium">{c.label || c.siteId || t("settings.frontDesk.unnamed", "Unnamed site")}</div>
                <div className="text-xs text-muted-foreground">
                  {c.status === "active"
                    ? t("settings.frontDesk.lastUsed", "Paired {{paired}}. Last used {{used}}.", { paired: when(c.pairedAt), used: when(c.lastUsedAt) || t("settings.frontDesk.never", "never") })
                    : c.pairingExpiresAt
                      ? t("settings.frontDesk.waiting", "Waiting for the site to pair. Code valid until {{time}}.", { time: when(c.pairingExpiresAt) })
                      : t("settings.frontDesk.codeExpired", "The pairing code has expired. Make a new one.")}
                </div>
              </div>
              <Badge variant={c.status === "active" ? "default" : "secondary"}>
                {c.status === "active" ? t("settings.frontDesk.active", "Connected") : t("settings.frontDesk.pending", "Not paired yet")}
              </Badge>
              <Button size="sm" variant="outline" onClick={() => newCode.mutate(c)} disabled={newCode.isPending}>
                {t("settings.frontDesk.newCodeButton", "New pairing code")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => disconnect(c)} disabled={revoke.isPending}>
                <Unplug className="h-4 w-4 mr-1" />
                {t("settings.frontDesk.disconnect", "Disconnect")}
              </Button>
              {c.status === "active" && <PaidSitePermissions key={`${c.id}:${c.pairedAt}`} connection={c} scope={scope} />}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
