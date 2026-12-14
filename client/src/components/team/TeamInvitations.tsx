/**
 * Invite people to the active company (#471 phase 3).
 * Owners and admins see this. The server checks the role on every request.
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

interface CompanyList {
  activeCompanyId: string | null;
  companies: Array<{ id: string; name: string | null; role: string | null }>;
}
interface Invitation {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
}

export function TeamInvitations() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [lastLink, setLastLink] = useState<string | null>(null);

  const { data: companyList } = useQuery<CompanyList>({ queryKey: ["/api/auth/companies"] });
  const active = companyList?.companies.find((c) => c.id === companyList.activeCompanyId);
  const canManage = active?.role === "owner" || active?.role === "admin";

  const { data: list } = useQuery<{ invitations: Invitation[] }>({
    queryKey: ["/api/company/invitations"],
    enabled: canManage,
  });

  const invite = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/company/invitations", { email, role });
      return res.json();
    },
    onSuccess: (body: { inviteUrl: string; emailSent: boolean }) => {
      setEmail("");
      setLastLink(body.inviteUrl);
      queryClient.invalidateQueries({ queryKey: ["/api/company/invitations"] });
      toast({
        title: body.emailSent
          ? t("team.inviteSent", { defaultValue: "Invitation sent" })
          : t("team.inviteReady", { defaultValue: "Invitation ready. Email isn't set up, so share the link below." }),
      });
    },
    onError: (error: Error) => {
      toast({ title: t("team.inviteFailed", { defaultValue: "Could not send the invitation" }), description: error.message, variant: "destructive" });
    },
  });

  const cancel = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/company/invitations/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/company/invitations"] }),
  });

  if (!canManage) {
    return (
      <Card className="p-6">
        <p className="text-base text-muted-foreground">
          {t("team.onlyManagers", { defaultValue: "Only an owner or admin of this company can invite people." })}
        </p>
      </Card>
    );
  }

  return (
    <Card className="p-6 space-y-6">
      <div className="space-y-2">
        <h3 className="text-lg font-semibold">{t("team.inviteTitle", { defaultValue: "Invite people" })}</h3>
        <p className="text-base text-muted-foreground">
          {t("team.inviteHelp", { defaultValue: "They get an email with a link. It works once and expires in 7 days." })}
        </p>
      </div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          invite.mutate();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="invite-email" className="text-base">{t("team.email", { defaultValue: "Email address" })}</Label>
          <Input id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="text-base h-11" data-testid="input-invite-email" />
        </div>
        <div className="space-y-2">
          <Label className="text-base">{t("team.role", { defaultValue: "Role" })}</Label>
          <div className="flex gap-3">
            <Button type="button" variant={role === "member" ? "default" : "outline"} className="h-11 text-base" onClick={() => setRole("member")} data-testid="button-role-member">
              {t("team.roleMember", { defaultValue: "Member" })}
            </Button>
            {active?.role === "owner" && (
              <Button type="button" variant={role === "admin" ? "default" : "outline"} className="h-11 text-base" onClick={() => setRole("admin")} data-testid="button-role-admin">
                {t("team.roleAdmin", { defaultValue: "Admin" })}
              </Button>
            )}
          </div>
        </div>
        <Button type="submit" className="h-11 text-base" disabled={invite.isPending || !email} data-testid="button-send-invite">
          {t("team.send", { defaultValue: "Send invitation" })}
        </Button>
      </form>

      {lastLink && (
        <div className="space-y-2">
          <Label className="text-base">{t("team.link", { defaultValue: "Invitation link (shown once)" })}</Label>
          <Input readOnly value={lastLink} className="text-base h-11" onFocus={(e) => e.currentTarget.select()} data-testid="input-invite-link" />
        </div>
      )}

      <div className="space-y-3">
        <h4 className="text-base font-semibold">{t("team.pending", { defaultValue: "Waiting to be accepted" })}</h4>
        {(list?.invitations ?? []).length === 0 ? (
          <p className="text-base text-muted-foreground">{t("team.none", { defaultValue: "No open invitations." })}</p>
        ) : (
          <ul className="space-y-3">
            {list!.invitations.map((inv) => (
              <li key={inv.id} className="flex items-center justify-between gap-3 text-base">
                <span className="truncate">
                  {inv.email} · {inv.role === "admin" ? t("team.roleAdmin", { defaultValue: "Admin" }) : t("team.roleMember", { defaultValue: "Member" })}
                </span>
                <Button variant="outline" className="h-10 text-base" onClick={() => cancel.mutate(inv.id)} data-testid={`button-cancel-invite-${inv.id}`}>
                  {t("team.cancel", { defaultValue: "Cancel" })}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
