import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Loader2, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

/**
 * "Connect Titan Central": links the signed-in user to their Titan Central (Logto) identity, so they can
 * use "Sign in with Titan Central" next time. Hidden unless the server has Central sign-in turned on.
 */
export function TitanCentralConnect() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/central/status", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : { enabled: false }))
      .then((body) => { if (!cancelled) setEnabled(body?.enabled === true); })
      .catch(() => undefined);
    const params = new URLSearchParams(window.location.search);
    if (params.get("central_linked") === "1") {
      toast({ title: t("settings.central.linkedTitle", "Titan Central connected"), description: t("settings.central.linkedBody", "You can now sign in with Titan Central.") });
      window.history.replaceState(null, "", window.location.pathname);
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!enabled) return null;

  const connect = async () => {
    setBusy(true);
    try {
      const res = await apiRequest("POST", "/api/auth/central/link", {});
      const body = await res.json();
      if (typeof body?.url !== "string") throw new Error("no url");
      window.location.href = body.url;
    } catch {
      setBusy(false);
      toast({ title: t("settings.central.failedTitle", "Couldn't start Titan Central"), description: t("settings.central.failedBody", "Please try again in a moment."), variant: "destructive" });
    }
  };

  return (
    <div>
      <h3 className="text-lg font-semibold mb-2">{t("settings.central.title", "Titan Central")}</h3>
      <p className="text-sm text-muted-foreground mb-4">
        {t("settings.central.description", "Connect your Titan Central account to sign in to Supercharged with it.")}
      </p>
      <Button onClick={connect} disabled={busy} variant="outline" data-testid="button-connect-titan-central">
        {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <ExternalLink className="h-4 w-4 mr-2" />}
        {t("settings.central.connect", "Connect Titan Central")}
      </Button>
    </div>
  );
}
