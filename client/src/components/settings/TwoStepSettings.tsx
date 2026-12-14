/**
 * Two-step sign-in settings (#471 phase 4).
 * Anyone can turn it on. Platform admins must keep it on; the server refuses to turn it off for them.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { BackupCodeList } from "@/pages/TwoStepSignIn";

interface TwoStepStatus {
  enabled: boolean;
  required: boolean;
  available: boolean;
  backupCodesLeft: number;
}

const STATUS_KEY = ["/api/auth/two-step"];

export function TwoStepSettings() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const { data: status } = useQuery<TwoStepStatus>({ queryKey: STATUS_KEY });

  const failed = (error: unknown) =>
    toast({ title: t("twoStep.failed", { defaultValue: "That didn't work" }), description: (error as Error).message, variant: "destructive" });
  const done = (codes?: string[]) => {
    setCode("");
    setPassword("");
    setSetup(null);
    if (codes) setNewCodes(codes);
    queryClient.invalidateQueries({ queryKey: STATUS_KEY });
  };

  const start = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/two-step/setup", {})).json(),
    onSuccess: (body: { secret: string; otpauthUrl: string }) => setSetup(body),
    onError: failed,
  });
  const enable = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/two-step/enable", { code })).json(),
    onSuccess: (body: { backupCodes: string[] }) => done(body.backupCodes),
    onError: failed,
  });
  const renew = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/two-step/backup-codes", { code })).json(),
    onSuccess: (body: { backupCodes: string[] }) => done(body.backupCodes),
    onError: failed,
  });
  const disable = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/two-step/disable", { password, code })).json(),
    onSuccess: () => {
      done();
      toast({ title: t("twoStep.turnedOff", { defaultValue: "Two-step sign-in is off" }) });
    },
    onError: failed,
  });

  if (!status) return null;

  const codeInput = (
    <div className="space-y-2">
      <Label htmlFor="two-step-settings-code">{t("twoStep.codeOrBackup", { defaultValue: "Code from your app (or a backup code)" })}</Label>
      <Input id="two-step-settings-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" className="text-lg" data-testid="input-two-step-settings-code" />
    </div>
  );

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h3 className="text-lg font-semibold">{t("twoStep.settingsTitle", { defaultValue: "Two-step sign-in" })}</h3>
        <p className="text-muted-foreground">
          {status.enabled
            ? t("twoStep.onBody", { defaultValue: "On. You'll enter a code from your authenticator app after your password. Backup codes left: {{count}}.", count: status.backupCodesLeft })
            : status.required
              ? t("twoStep.requiredBody", { defaultValue: "Admin accounts need two-step sign-in. You'll be asked to set it up when you next sign in, or you can do it now." })
              : t("twoStep.offBody", { defaultValue: "Off. Turn it on to ask for a code from an authenticator app after your password." })}
        </p>
      </div>

      {newCodes && (
        <div className="space-y-3">
          <p>{t("twoStep.saveCodesBody", { defaultValue: "Each code works once if you can't use your authenticator app. Keep them somewhere safe. They won't be shown again." })}</p>
          <BackupCodeList codes={newCodes} />
          <Button variant="outline" onClick={() => setNewCodes(null)} data-testid="button-two-step-codes-saved">
            {t("twoStep.saved", { defaultValue: "I've saved them" })}
          </Button>
        </div>
      )}

      {!status.available && !status.enabled && (
        <p className="text-muted-foreground">{t("twoStep.unavailable", { defaultValue: "Two-step sign-in isn't set up on this server yet." })}</p>
      )}

      {status.available && !status.enabled && !setup && (
        <Button onClick={() => start.mutate()} disabled={start.isPending} data-testid="button-two-step-setup">
          {t("twoStep.turnOn", { defaultValue: "Turn on two-step sign-in" })}
        </Button>
      )}

      {setup && (
        <div className="space-y-3">
          <Button asChild variant="outline">
            <a href={setup.otpauthUrl} data-testid="link-two-step-settings-otpauth">{t("twoStep.openApp", { defaultValue: "Open in authenticator app" })}</a>
          </Button>
          <p className="break-all rounded border px-3 py-2 font-mono text-lg" data-testid="text-two-step-settings-secret">
            {setup.secret.match(/.{1,4}/g)?.join(" ")}
          </p>
          {codeInput}
          <Button onClick={() => enable.mutate()} disabled={enable.isPending || code.trim().length < 6} data-testid="button-two-step-enable">
            {t("twoStep.confirmOn", { defaultValue: "Turn on" })}
          </Button>
        </div>
      )}

      {status.enabled && (
        <div className="space-y-3">
          {codeInput}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => renew.mutate()} disabled={renew.isPending || code.trim().length < 6} data-testid="button-two-step-new-codes">
              {t("twoStep.newCodes", { defaultValue: "Make new backup codes" })}
            </Button>
          </div>
          {!status.required && (
            <div className="space-y-2">
              <Label htmlFor="two-step-settings-password">{t("twoStep.passwordToTurnOff", { defaultValue: "Password (to turn it off)" })}</Label>
              <Input id="two-step-settings-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="input-two-step-settings-password" />
              <Button variant="destructive" onClick={() => disable.mutate()} disabled={disable.isPending || !password || code.trim().length < 6} data-testid="button-two-step-disable">
                {t("twoStep.turnOff", { defaultValue: "Turn off two-step sign-in" })}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
