/**
 * /invite/:token (#471 phase 3). Accepting needs a signed-in account with the invited email.
 * When nobody is signed in, the token is kept for this tab and the person is sent to sign in;
 * the login page brings them back here afterwards.
 */
import { useState } from "react";
import { useParams, Link } from "wouter";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { AuthStorage } from "@/lib/auth-storage";

export const PENDING_INVITE_KEY = "pendingInviteToken";

export default function AcceptInvitation() {
  const { t } = useTranslation();
  const params = useParams<{ token?: string }>();
  const token = params?.token ?? "";
  const [state, setState] = useState<"idle" | "working" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const signedIn = AuthStorage.isAuthenticated();

  if (!signedIn) {
    try {
      sessionStorage.setItem(PENDING_INVITE_KEY, token);
    } catch {
      /* storage blocked: the person can open the link again after signing in */
    }
  }

  const accept = async () => {
    setState("working");
    try {
      const res = await apiRequest("POST", "/api/invitations/accept", { token });
      const body = await res.json();
      sessionStorage.removeItem(PENDING_INVITE_KEY);
      const sw = await apiRequest("POST", "/api/auth/switch-company", { companyId: body.companyId });
      const swBody = await sw.json();
      AuthStorage.setToken(swBody.token);
      if (swBody.expiresIn) AuthStorage.setTokenExpiry(swBody.expiresIn);
      setState("done");
      window.location.href = "/app";
    } catch (error) {
      setState("error");
      setMessage((error instanceof Error && error.message) || t("invite.failed", { defaultValue: "Could not accept the invitation" }));
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <Card className="p-8 max-w-md w-full space-y-6">
        <h1 className="text-2xl font-semibold">{t("invite.title", { defaultValue: "You're invited" })}</h1>
        {!signedIn ? (
          <>
            <p className="text-base">
              {t("invite.signInFirst", { defaultValue: "Sign in, or create an account, with the email address the invitation was sent to. You'll come back here to accept." })}
            </p>
            <div className="flex gap-3">
              <Link href="/login"><Button className="h-11 text-base">{t("invite.signIn", { defaultValue: "Sign in" })}</Button></Link>
              <Link href="/register"><Button variant="outline" className="h-11 text-base">{t("invite.register", { defaultValue: "Create account" })}</Button></Link>
            </div>
          </>
        ) : (
          <>
            <p className="text-base">{t("invite.acceptHelp", { defaultValue: "Accept to join the company. You can switch between companies from the account menu." })}</p>
            {state === "error" && <p className="text-base text-destructive" role="alert">{message}</p>}
            <Button className="h-11 text-base" onClick={accept} disabled={state === "working" || state === "done"} data-testid="button-accept-invite">
              {t("invite.accept", { defaultValue: "Accept invitation" })}
            </Button>
          </>
        )}
      </Card>
    </div>
  );
}
