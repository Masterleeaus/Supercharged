/**
 * Connected apps (#351, #353). One column, sized for a tablet: each connector shows its state, last success,
 * errors, stuck changes and sign-in expiry, the problems with their fixes, and the actions an admin can take.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import {
  connectorErrorText,
  connectorsQueryKey,
  disconnectConnector,
  isSafeOAuthUrl,
  listConnectors,
  saveApiKey,
  setPaused,
  startOAuth,
  testConnector,
  type ConnectorHealthState,
  type ConnectorRow,
} from "@/lib/connectors-api";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertTriangle, Loader2, Plug, RefreshCw } from "lucide-react";

const STATE_LABEL: Record<ConnectorHealthState, string> = {
  healthy: "Working",
  attention: "Needs a look",
  failing: "Not working",
  paused: "Paused",
  not_connected: "Not connected",
};

const STATE_VARIANT: Record<ConnectorHealthState, "default" | "secondary" | "destructive" | "outline"> = {
  healthy: "default",
  attention: "secondary",
  failing: "destructive",
  paused: "outline",
  not_connected: "outline",
};

function when(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "Unknown" : d.toLocaleString();
}

function ConnectorCard({ row }: { row: ConnectorRow }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: connectorsQueryKey });

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    try {
      await work();
    } catch (err) {
      const { message, fix } = connectorErrorText(err);
      toast({ title: message, description: fix ?? undefined, variant: "destructive" });
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const connectKey = () =>
    run("key", async () => {
      await saveApiKey(row.connectorId, apiKey.trim());
      setApiKey("");
      toast({ title: t("connectors.connected", "Connected") });
    });

  const connectOAuth = () =>
    run("oauth", async () => {
      const url = await startOAuth(row.connectorId);
      if (!isSafeOAuthUrl(url)) throw new Error("unsafe sign-in address");
      window.location.assign(url);
    });

  const test = () =>
    run("test", async () => {
      const result = await testConnector(row.connectorId);
      if ("guide" in result) toast({ title: result.guide.message, description: result.guide.fix, variant: "destructive" });
      else toast({ title: t("connectors.testOk", "The connection works") });
    });

  const togglePause = () => run("pause", () => setPaused(row.connectorId, !row.paused));

  const disconnect = () => {
    if (!window.confirm(t("connectors.confirmDisconnect", "Disconnect {{name}}? Its saved sign-in is removed.", { name: row.displayName }))) return;
    void run("disconnect", () => disconnectConnector(row.connectorId));
  };

  return (
    <Card className="p-4 space-y-3" data-testid={`connector-${row.connectorId}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Plug className="h-5 w-5 shrink-0 text-muted-foreground" />
          <span className="font-semibold truncate">{row.displayName}</span>
        </div>
        <Badge variant={STATE_VARIANT[row.state]}>{t(`connectors.state.${row.state}`, STATE_LABEL[row.state])}</Badge>
      </div>

      {row.connected && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t("connectors.lastSuccess", "Last worked")}</dt>
          <dd>{when(row.lastSuccessAt)}</dd>
          <dt className="text-muted-foreground">{t("connectors.errors", "Errors")}</dt>
          <dd>{row.errorCount}</dd>
          <dt className="text-muted-foreground">{t("connectors.stuck", "Stuck changes")}</dt>
          <dd>{row.deadLetterCount}</dd>
          {row.auth === "oauth2" && (
            <>
              <dt className="text-muted-foreground">{t("connectors.expires", "Sign-in expires")}</dt>
              <dd>{row.tokenExpiresAt ? when(row.tokenExpiresAt) : t("connectors.noExpiry", "No expiry")}</dd>
            </>
          )}
        </dl>
      )}

      {row.problems.length > 0 && (
        <Alert variant={row.state === "failing" ? "destructive" : "default"}>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{row.problems[0].message}</AlertTitle>
          <AlertDescription>
            <ul className="space-y-1">
              {row.problems.map((p) => (
                <li key={p.code}>{p.fix}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {!row.connected && row.auth === "api_key" && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (apiKey.trim()) void connectKey();
          }}
        >
          <Label htmlFor={`key-${row.connectorId}`}>{t("connectors.apiKey", "API key")}</Label>
          <div className="flex gap-2">
            <Input
              id={`key-${row.connectorId}`}
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              maxLength={4096}
            />
            <Button type="submit" disabled={!apiKey.trim() || busy !== null}>
              {busy === "key" ? <Loader2 className="h-4 w-4 animate-spin" /> : t("connectors.connect", "Connect")}
            </Button>
          </div>
        </form>
      )}

      {!row.connected && row.auth === "oauth2" && (
        row.oauthAvailable ? (
          <Button onClick={() => void connectOAuth()} disabled={busy !== null} className="w-full sm:w-auto">
            {busy === "oauth" ? <Loader2 className="h-4 w-4 animate-spin" /> : t("connectors.signIn", "Sign in to connect")}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">{t("connectors.oauthNotSetUp", "Sign-in for this app is not set up on this server yet.")}</p>
        )
      )}

      {row.connected && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void test()} disabled={busy !== null || row.paused}>
            {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : t("connectors.test", "Test")}
          </Button>
          <Button variant="outline" onClick={() => void togglePause()} disabled={busy !== null}>
            {row.paused ? t("connectors.resume", "Resume") : t("connectors.pause", "Pause")}
          </Button>
          <Button variant="destructive" onClick={disconnect} disabled={busy !== null}>
            {t("connectors.disconnect", "Disconnect")}
          </Button>
        </div>
      )}
    </Card>
  );
}

export default function ConnectorsPage() {
  const { t } = useTranslation();
  const query = useQuery({ queryKey: connectorsQueryKey, queryFn: listConnectors, retry: false });

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{t("connectors.title", "Connected apps")}</h1>
        <Button variant="ghost" size="icon" aria-label={t("connectors.refresh", "Refresh")} onClick={() => void query.refetch()}>
          <RefreshCw className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} />
        </Button>
      </div>

      {query.isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      )}

      {query.isError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{connectorErrorText(query.error).message}</AlertTitle>
          {connectorErrorText(query.error).fix && <AlertDescription>{connectorErrorText(query.error).fix}</AlertDescription>}
        </Alert>
      )}

      {query.data && query.data.length === 0 && (
        <p className="text-muted-foreground">{t("connectors.none", "No apps are turned on for this server yet.")}</p>
      )}

      {query.data?.map((row) => <ConnectorCard key={row.connectorId} row={row} />)}
    </div>
  );
}
