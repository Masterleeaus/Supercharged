import { useState, type FormEvent } from "react";
import { AuthStorage } from "@/lib/auth-storage";
import { checkedWorkspaceAuthorization } from "@/lib/workspace-company-request";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { starterIndustries, starterPath, starterServiceFields, starterCalendarDraft, type StarterIndustry, type StarterSelection } from "@/lib/business-onboarding-starter";
import type { ServiceFields } from "@/lib/business-service-form";
import type { CalendarDraft } from "@/lib/initial-calendar-draft";

export function StarterServiceSuggestions({ companyId, actorId, disabled, onChoose }: {
  companyId: string; actorId: string; disabled: boolean; onChoose: (fields: ServiceFields, calendar:CalendarDraft) => void;
}) {
  const [selection, setSelection] = useState<StarterSelection>({
    industry: "general", currency: "", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
  });
  const preview = useMutation({
    mutationFn: async (requested: StarterSelection) => {
      checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(), companyId, actorId);
      const response = await apiRequest("GET", starterPath(requested), undefined, { expectedCompanyId: companyId, expectedActorId: actorId });
      const data = await response.json();
      checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(), companyId, actorId);
      return {services:starterServiceFields(data, requested),calendar:starterCalendarDraft(data,requested)};
    },
    retry: false,
  });
  const change = <K extends keyof StarterSelection>(key: K, value: StarterSelection[K]) => {
    preview.reset();
    setSelection(previous => ({ ...previous, [key]: value }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!preview.isPending && !disabled) preview.mutate({ ...selection, currency: selection.currency.trim().toUpperCase(), timezone: selection.timezone.trim() });
  };
  const locked = disabled || preview.isPending;
  return <Card className="space-y-4 p-4 md:p-6">
    <h2 className="text-lg font-semibold">Start with suggested services</h2>
    <p className="text-sm text-muted-foreground">Choose your industry and review suggested services. Nothing is created until you confirm a price and save a service.</p>
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <Label className="grid gap-2">Industry<select className="h-11 rounded-md border bg-background px-3 capitalize" disabled={locked} value={selection.industry} onChange={event=>change("industry",event.target.value as StarterIndustry)}>
        {starterIndustries.map(industry=><option key={industry} value={industry}>{industry}</option>)}
      </select></Label>
      <Label className="grid gap-2">Currency<Input disabled={locked} required maxLength={3} className="h-11 uppercase" placeholder="AUD" value={selection.currency} onChange={event=>change("currency",event.target.value)}/></Label>
      <Label className="grid gap-2 sm:col-span-2">Timezone<Input disabled={locked} required maxLength={100} className="h-11" value={selection.timezone} onChange={event=>change("timezone",event.target.value)}/></Label>
      <div><Button type="submit" variant="outline" disabled={locked}>{preview.isPending ? "Loading…" : "Show suggestions"}</Button></div>
    </form>
    {preview.isError && <p role="alert" className="text-sm text-destructive">{preview.error instanceof Error ? preview.error.message : "Could not load suggestions."}</p>}
    {preview.data?.services.map((fields, index)=><div className="flex flex-wrap items-center justify-between gap-3 rounded border p-3" key={index}>
      <div><p className="font-medium">{fields.name}</p><p className="text-sm text-muted-foreground">{fields.duration} min · Price not set</p></div>
      <Button type="button" variant="outline" disabled={locked} onClick={()=>{if(preview.data)onChoose(fields,preview.data.calendar);}}>Review service</Button>
    </div>)}
  </Card>;
}
