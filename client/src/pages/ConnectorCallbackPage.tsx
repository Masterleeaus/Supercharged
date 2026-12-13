/**
 * Return page for an app sign-in (#351). The app sends the person back here with ?state=&code=. The page hands
 * both to the signed-in API, which checks the connect was started by this company, then goes back to the list.
 * The code is removed from the address bar straight away so it does not stay in the browser history.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import { queryClient } from "@/lib/queryClient";
import { completeOAuth, connectorErrorText, connectorsQueryKey } from "@/lib/connectors-api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Loader2 } from "lucide-react";

export default function ConnectorCallbackPage() {
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  const [error, setError] = useState<{ message: string; fix: string | null } | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const state = params.get("state") ?? "";
    const code = params.get("code") ?? "";
    const denied = params.get("error");
    window.history.replaceState(null, "", window.location.pathname);
    if (denied || !state || !code) {
      setError({ message: t("connectors.callbackDenied", "The app sign-in was cancelled or did not finish."), fix: t("connectors.callbackRetry", "Go back and press Sign in to connect again.") });
      return;
    }
    completeOAuth(state, code)
      .then(async () => {
        await queryClient.invalidateQueries({ queryKey: connectorsQueryKey });
        navigate("/app/connectors", { replace: true });
      })
      .catch((err) => setError(connectorErrorText(err)));
  }, [navigate, t]);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-4">
      {error ? (
        <>
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>{error.message}</AlertTitle>
            {error.fix && <AlertDescription>{error.fix}</AlertDescription>}
          </Alert>
          <Button onClick={() => navigate("/app/connectors", { replace: true })}>{t("connectors.back", "Back to connected apps")}</Button>
        </>
      ) : (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{t("connectors.finishing", "Finishing the connection…")}</span>
        </div>
      )}
    </div>
  );
}
