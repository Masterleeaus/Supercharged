/**
 * Owner-only amount for Agent Team money requests (issue 489).
 * Owners and admins see the amount; only the owner can change it (the server enforces that).
 * Members get a 403 from the server, so the card stays hidden for them.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ApiError, queryClient } from "@/lib/queryClient";
import { readTeamLimit, saveTeamLimit, teamLimitQueryKey } from "@/lib/approvals-api";
import { dollarsToCents, formatCents, teamRefusalOf } from "@/lib/team-approvals";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Users } from "lucide-react";

export function TeamLimitCard() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const query = useQuery({
    queryKey: teamLimitQueryKey,
    queryFn: readTeamLimit,
    retry: false,
    staleTime: 60_000,
  });

  const save = useMutation({
    mutationFn: (cents: number) => saveTeamLimit(cents, query.data?.revision ?? null),
    onSuccess: (limit) => {
      queryClient.setQueryData(teamLimitQueryKey, limit);
      setEditing(false);
      toast({ title: t("approvals.team.limit.saved", { amount: formatCents(limit.ownerOnlyAboveCents) }) });
    },
    onError: (err: unknown) => {
      const refusal = teamRefusalOf(err);
      if (refusal === "conflict") void queryClient.invalidateQueries({ queryKey: teamLimitQueryKey });
      toast({
        title: t("approvals.team.limit.saveFailed"),
        description: refusal === "unknown" ? t("errors.generic") : t(`approvals.team.limit.refusal.${refusal}`),
        variant: "destructive",
      });
    },
  });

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
          <Button type="submit" disabled={cents === null || save.isPending} data-testid="button-save-team-limit">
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
