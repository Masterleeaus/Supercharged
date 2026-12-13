/**
 * Follow-up schedules (#361). One column, sized for a tablet. For quotes, unpaid invoices and new leads an
 * admin sets the days after which a reminder goes out, when a person takes over, and when a quote expires.
 * A payment request step is always held for a person's approval before it is sent.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import {
  daysToHours,
  followUpSchedulesQueryKey,
  getFollowUpSchedules,
  hoursToDays,
  resetFollowUpSchedule,
  saveFollowUpSchedule,
  scheduleErrorText,
  type FollowUpKind,
  type FollowUpSchedule,
  type StepKind,
} from "@/lib/follow-up-schedules-api";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertTriangle, Loader2, Plus, Trash2 } from "lucide-react";

const TITLE: Record<FollowUpKind, string> = {
  quote: "Quotes with no answer",
  invoice: "Unpaid invoices",
  lead: "New leads",
};

const ANCHOR: Record<FollowUpKind, string> = {
  quote: "after the quote is sent",
  invoice: "after the due date",
  lead: "after the lead comes in",
};

const MAX_STEPS = 10;

function ScheduleCard({ initial, edited }: { initial: FollowUpSchedule; edited: boolean }) {
  const { toast } = useToast();
  const [draft, setDraft] = useState<FollowUpSchedule>(initial);
  const [problems, setProblems] = useState<string[]>([]);
  useEffect(() => setDraft(initial), [initial]);

  const kind = draft.kind;
  const refresh = () => queryClient.invalidateQueries({ queryKey: followUpSchedulesQueryKey });

  const save = useMutation({
    mutationFn: () => saveFollowUpSchedule(draft),
    onSuccess: () => {
      setProblems([]);
      toast({ title: "Schedule saved" });
      void refresh();
    },
    onError: (err) => {
      const { message, errors } = scheduleErrorText(err);
      setProblems(errors);
      toast({ title: message, variant: "destructive" });
    },
  });

  const reset = useMutation({
    mutationFn: () => resetFollowUpSchedule(kind),
    onSuccess: () => {
      setProblems([]);
      toast({ title: "Back to the standard schedule" });
      void refresh();
    },
    onError: (err) => toast({ title: scheduleErrorText(err).message, variant: "destructive" }),
  });

  const setStep = (i: number, change: Partial<{ days: number; kind: StepKind }>) =>
    setDraft((d) => ({
      ...d,
      steps: d.steps.map((s, j) =>
        j === i ? { afterHours: change.days !== undefined ? daysToHours(change.days) : s.afterHours, kind: change.kind ?? s.kind } : s,
      ),
    }));

  const addStep = () =>
    setDraft((d) => {
      const last = d.steps[d.steps.length - 1];
      return { ...d, steps: [...d.steps, { afterHours: (last ? last.afterHours : 0) + 7 * 24, kind: "reminder" }] };
    });

  const busy = save.isPending || reset.isPending;

  return (
    <Card className="p-4 space-y-4" data-testid={`follow-up-${kind}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{TITLE[kind]}</h2>
        <Badge variant={edited ? "default" : "outline"}>{edited ? "Your schedule" : "Standard schedule"}</Badge>
      </div>

      <div className="space-y-2">
        {draft.steps.map((step, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Label htmlFor={`${kind}-step-${i}`} className="sr-only">Days {ANCHOR[kind]}</Label>
            <Input
              id={`${kind}-step-${i}`}
              type="number"
              min={1}
              max={365}
              className="w-20"
              value={hoursToDays(step.afterHours)}
              onChange={(e) => setStep(i, { days: Number(e.target.value) || 1 })}
            />
            <span className="text-sm text-muted-foreground">days {ANCHOR[kind]}:</span>
            <select
              aria-label="What is sent"
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={step.kind}
              onChange={(e) => setStep(i, { kind: e.target.value as StepKind })}
            >
              <option value="reminder">Friendly reminder</option>
              {kind !== "lead" && <option value="payment_demand">Payment request (needs your approval)</option>}
            </select>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove this step"
              disabled={draft.steps.length <= 1 || busy}
              onClick={() => setDraft((d) => ({ ...d, steps: d.steps.filter((_, j) => j !== i) }))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={addStep} disabled={draft.steps.length >= MAX_STEPS || busy}>
          <Plus className="h-4 w-4 mr-1" /> Add a step
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor={`${kind}-escalate`}>Hand to a person after</Label>
        <Input
          id={`${kind}-escalate`}
          type="number"
          min={1}
          max={MAX_STEPS}
          className="w-20"
          value={draft.escalateAfterAttempts}
          onChange={(e) => setDraft((d) => ({ ...d, escalateAfterAttempts: Number(e.target.value) || 1 }))}
        />
        <span className="text-sm text-muted-foreground">messages with no answer</span>
      </div>

      {kind === "quote" && (
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="quote-expire">Quote expires after</Label>
          <Input
            id="quote-expire"
            type="number"
            min={1}
            max={365}
            className="w-20"
            placeholder="Never"
            value={draft.expireAfterHours === null ? "" : hoursToDays(draft.expireAfterHours)}
            onChange={(e) =>
              setDraft((d) => ({ ...d, expireAfterHours: e.target.value === "" ? null : daysToHours(Number(e.target.value) || 1) }))
            }
          />
          <span className="text-sm text-muted-foreground">days (leave empty for never)</span>
        </div>
      )}

      {problems.length > 0 && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>The schedule was not saved</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex gap-2">
        <Button onClick={() => save.mutate()} disabled={busy}>
          {save.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Save
        </Button>
        {edited && (
          <Button variant="outline" onClick={() => reset.mutate()} disabled={busy}>
            Use the standard schedule
          </Button>
        )}
      </div>
    </Card>
  );
}

export default function FollowUpSchedulesPage() {
  const query = useQuery({ queryKey: followUpSchedulesQueryKey, queryFn: getFollowUpSchedules });

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <div>
        <h1 className="text-2xl font-bold">Follow-ups</h1>
        <p className="text-sm text-muted-foreground">
          When reminders go out for quotes, unpaid invoices and new leads. Messages respect each customer's consent
          and quiet hours, and a payment request always waits for your approval.
        </p>
      </div>
      {query.isLoading && <Skeleton className="h-48 w-full" />}
      {query.isError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{scheduleErrorText(query.error).message}</AlertTitle>
          <AlertDescription>Try again in a minute.</AlertDescription>
        </Alert>
      )}
      {query.data &&
        (["quote", "invoice", "lead"] as const).map((kind) => (
          <ScheduleCard key={kind} initial={query.data.schedules[kind]} edited={query.data.edited[kind]} />
        ))}
    </div>
  );
}
