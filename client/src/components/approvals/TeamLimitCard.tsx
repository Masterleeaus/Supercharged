/**
 * Owner-only amount for Agent Team money requests (issue 489).
 * Owners and admins see the amount; only the owner can change it (the server enforces that).
 * Members get a 403 from the server, so the card stays hidden for them.
 *
 * Bound to the active company and the signed-in user, following the workspace pattern in SmartTaskSettings:
 * the cache key carries both, every request checks the bearer still belongs to them before and after it is
 * sent, and the editor is keyed on both so switching company or user drops any open draft and ignores a save
 * that was still in flight. The server's own checks stay authoritative.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ApiError, apiRequest, queryClient } from "@/lib/queryClient";
import { AuthStorage } from "@/lib/auth-storage";
import { checkedWorkspaceAuthorization, workspaceActorId } from "@/lib/workspace-company-request";
import { readTeamLimit, saveTeamLimit, type TeamLimitScope } from "@/lib/approvals-api";
import { dollarsToCents, formatCents, teamLimitQueryKey, teamRefusalOf } from "@/lib/team-approvals";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Users } from "lucide-react";

type CompanyList = { activeCompanyId: string | null; companies: Array<{ id: string; role: string | null }> };

/** Thrown when the bearer no longer belongs to the company and user this card was opened for. */
class SessionChanged extends Error {}

export function TeamLimitCard() {
  const companies = useQuery({
    queryKey: ["/api/auth/companies"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/auth/companies");
      return response.json() as Promise<CompanyList>;
    },
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  if (!companies.isSuccess) return null;
  const active = companies.data.companies.find((c) => c.id === companies.data.activeCompanyId);
  // Members are refused by the server; there is nothing for them to see or change here.
  if (!active || !["owner", "admin"].includes(active.role ?? "")) return null;
  let actorId: string;
  try {
    actorId = workspaceActorId(AuthStorage.getAuthHeader(), active.id);
  } catch {
    return null;
  }
  return <TeamLimitEditor key={`${active.id}:${actorId}`} companyId={active.id} actorId={actorId} />;
}

function TeamLimitEditor({ companyId, actorId }: { companyId: string; actorId: string }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [sessionValid, setSessionValid] = useState(true);
  const alive = useRef(true);
  const scope: TeamLimitScope = { expectedCompanyId: companyId, expectedActorId: actorId };
  const queryKey = teamLimitQueryKey(companyId, actorId);

  function verifySession() {
    try {
      checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(), companyId, actorId);
    } catch {
      throw new SessionChanged("Company or user session changed");
    }
  }

  useEffect(() => {
    alive.current = true;
    const sync = () => {
      try {
        verifySession();
        setSessionValid(true);
      } catch {
        // The company or user changed under this card: drop the draft so it can never be saved elsewhere.
        setSessionValid(false);
        setEditing(false);
        setDraft("");
      }
    };
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    return () => {
      alive.current = false;
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, [companyId, actorId]);

  const query = useQuery({
    queryKey,
    queryFn: async () => {
      verifySession();
      const limit = await readTeamLimit(scope);
      verifySession();
      return limit;
    },
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  const save = useMutation({
    mutationFn: async (cents: number) => {
      verifySession();
      const limit = await saveTeamLimit(cents, query.data?.revision ?? null, scope);
      verifySession();
      return limit;
    },
    onSuccess: (limit) => {
      queryClient.setQueryData(queryKey, limit);
      // A save that finishes after the company or user changed must not touch the new screen.
      if (!alive.current) return;
      setEditing(false);
      toast({ title: t("approvals.team.limit.saved", { amount: formatCents(limit.ownerOnlyAboveCents) }) });
    },
    onError: (err: unknown) => {
      if (!alive.current) return;
      if (err instanceof SessionChanged) {
        setSessionValid(false);
        setEditing(false);
        setDraft("");
        return;
      }
      const refusal = teamRefusalOf(err);
      if (refusal === "conflict") void queryClient.invalidateQueries({ queryKey });
      toast({
        title: t("approvals.team.limit.saveFailed"),
        description: refusal === "unknown" ? t("errors.generic") : t(`approvals.team.limit.refusal.${refusal}`),
        variant: "destructive",
      });
    },
  });

  if (!sessionValid) {
    return (
      <Card className="p-4" data-testid="card-team-limit">
        <p role="alert" className="text-sm">{t("approvals.team.limit.sessionChanged")}</p>
      </Card>
    );
  }
  // Members are refused by the server; there is nothing for them to see or change here.
  if (query.isError && query.error instanceof ApiError && query.error.status === 403) return null;
  if (query.isLoading || query.isError || !query.data) return null;

  const amount = formatCents(query.data.ownerOnlyAboveCents);
  const cents = dollarsToCents(draft);

  return (
    <Card className="p-4 space-y-3" data-testid="card-team-limit">
      <div className="flex items-start gap-2">
        <Users className="mt-0.5 h-5 w-5 text-primary" />
        <div className="space-y-1">
          <h2 className="text-base font-medium">{t("approvals.team.limit.title")}</h2>
          <p className="text-sm text-muted-foreground" data-testid="text-team-limit">
            {t("approvals.team.limit.body", { amount })}
          </p>
          {query.data.revision === null && (
            <p className="text-xs text-muted-foreground">{t("approvals.team.limit.default")}</p>
          )}
        </div>
      </div>

      {editing ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (cents !== null) save.mutate(cents);
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="team-limit-amount">{t("approvals.team.limit.label")}</Label>
            <Input
              id="team-limit-amount"
              inputMode="decimal"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="1,000"
              className="w-40"
              data-testid="input-team-limit"
            />
          </div>
          <Button
            type="submit"
            disabled={cents === null || save.isPending || query.isFetching}
            data-testid="button-save-team-limit"
          >
            {save.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {t("approvals.team.limit.save")}
          </Button>
          <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setEditing(false)}>
            {t("approvals.team.limit.cancel")}
          </Button>
          {draft.trim() !== "" && cents === null && (
            <p className="w-full text-xs text-destructive">{t("approvals.team.limit.badAmount")}</p>
          )}
        </form>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setDraft(String(query.data.ownerOnlyAboveCents / 100));
            setEditing(true);
          }}
          data-testid="button-edit-team-limit"
        >
          {t("approvals.team.limit.change")}
        </Button>
      )}
    </Card>
  );
}
