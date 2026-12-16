import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import {
  customerPath, customerSearchPath, customersPath, propertiesPath, scopedRows,
  customerFields, propertyFields, customerPayload, propertyPayload, emptyCustomer, emptyProperty, canRemoveCustomer,
  type Customer, type CustomerDetail, type Property, type CustomerFields, type PropertyFields,
} from "@/lib/customer-directory";

type CompanyList = { activeCompanyId: string | null; companies: Array<{ id: string; name: string | null; role: string | null }> };
async function read<T>(path: string): Promise<T> {
  const response = await apiRequest("GET", path);
  return response.json() as Promise<T>;
}
function ErrorNotice({ error }: { error: unknown }) {
  if (!error) return null;
  return <p role="alert" className="rounded border border-destructive p-3 text-sm text-destructive">{error instanceof Error ? error.message : "Request failed. Please try again."}</p>;
}
function Field({ label, value, onChange, maxLength, required = false, type = "text", multiline = false }: {
  label: string; value: string; onChange: (value: string) => void; maxLength: number; required?: boolean; type?: string; multiline?: boolean;
}) {
  return <Label className="grid gap-2 text-sm font-medium">
    {label}
    {multiline
      ? <Textarea value={value} onChange={e => onChange(e.target.value)} maxLength={maxLength} rows={3} required={required} />
      : <Input value={value} onChange={e => onChange(e.target.value)} maxLength={maxLength} required={required} type={type} className="h-11" />}
  </Label>;
}
function CustomerForm({ initial, busy, save, cancel }: { initial: CustomerFields; busy: boolean; save: (fields: CustomerFields) => void; cancel: () => void }) {
  const [fields, setFields] = useState(initial);
  const change = (key: keyof CustomerFields) => (value: string) => setFields(prev => ({ ...prev, [key]: value }));
  const submit = (event: FormEvent) => { event.preventDefault(); if (!busy && fields.name.trim()) save(fields); };
  return <form onSubmit={submit} className="space-y-4">
    <Field label="Customer name" required value={fields.name} onChange={change("name")} maxLength={200} />
    <Field label="Email" type="email" value={fields.email} onChange={change("email")} maxLength={320} />
    <Field label="Phone" type="tel" value={fields.phone} onChange={change("phone")} maxLength={50} />
    <Field label="Notes" multiline value={fields.notes} onChange={change("notes")} maxLength={5000} />
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy || !fields.name.trim()}>{busy ? "Saving…" : "Save customer"}</Button><Button type="button" variant="outline" onClick={cancel} disabled={busy}>Cancel</Button></div>
  </form>;
}
function PropertyForm({ initial, busy, save, cancel }: { initial: PropertyFields; busy: boolean; save: (fields: PropertyFields) => void; cancel: () => void }) {
  const [fields, setFields] = useState(initial);
  const change = (key: keyof PropertyFields) => (value: string) => setFields(prev => ({ ...prev, [key]: value }));
  const submit = (event: FormEvent) => { event.preventDefault(); if (!busy && fields.address.trim()) save(fields); };
  return <form onSubmit={submit} className="space-y-4">
    <Field label="Property name" value={fields.name} onChange={change("name")} maxLength={200} />
    <Field label="Street address" required value={fields.address} onChange={change("address")} maxLength={500} />
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="City / suburb" value={fields.city} onChange={change("city")} maxLength={120} />
      <Field label="State / region" value={fields.state} onChange={change("state")} maxLength={120} />
      <Field label="Postcode" value={fields.zip} onChange={change("zip")} maxLength={30} />
    </div>
    <Field label="Access and service notes" multiline value={fields.notes} onChange={change("notes")} maxLength={5000} />
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy || !fields.address.trim()}>{busy ? "Saving…" : "Save property"}</Button><Button type="button" variant="outline" onClick={cancel} disabled={busy}>Cancel</Button></div>
  </form>;
}
type Change = { method: "POST" | "PATCH" | "DELETE"; path: string; body?: unknown; after?: (data: unknown) => void };
function Section({ title, children }: { title: string; children: ReactNode }) {
  return <Card className="space-y-4 p-4 md:p-6"><h2 className="text-lg font-semibold">{title}</h2>{children}</Card>;
}
const rebookingLabels = {
  due_for_review: "Due for review",
  not_due: "Not yet due",
  existing_booking: "Already booked or waitlisted",
  open_job: "Open job — no reminder",
  booking_identity_review: "Possible unlinked booking — reconcile first",
  completion_unverified: "Completion evidence unavailable",
} as const;
type RebookingStatus = keyof typeof rebookingLabels;
type RebookingAssessment = {
  companyId: string; clientId: string; inactiveDays: number; assessedAt: string;
  truncated: boolean; sendAuthorized: false;
  opportunities: Array<{ serviceId: string; serviceName: string; lastCompletedJobId: string; lastCompletedAt: string | null; status: RebookingStatus }>;
};
function RebookingSection({ companyId, clientId }: { companyId: string; clientId: string }) {
  const [interval, setInterval] = useState("90");
  const days = Number(interval);
  const valid = /^[1-9][0-9]{0,3}$/.test(interval) && days <= 3650;
  const assessment = useQuery({
    queryKey: ["customer-rebooking", companyId, clientId, interval], enabled: false, retry: false, gcTime: 0,
    queryFn: async (): Promise<RebookingAssessment> => {
      if (!valid) throw new Error("Choose an interval of 1 to 3650 days");
      const response = await apiRequest("GET", customerPath(clientId) + "/rebooking-opportunities?inactiveDays=" + days, undefined, { expectedCompanyId: companyId });
      const { data } = await response.json() as { data: RebookingAssessment };
      if (!data || data.companyId !== companyId || data.clientId !== clientId || data.inactiveDays !== days || data.sendAuthorized !== false || !Array.isArray(data.opportunities)) throw new Error("Customer changed. Reload the workspace.");
      return data;
    },
  });
  return <Section title="Rebooking opportunities">
    <p className="text-sm text-muted-foreground">Review previously completed services against a chosen interval in UTC days. Existing bookings and open jobs are excluded from outreach suggestions.</p>
    <div className="flex flex-wrap items-end gap-3">
      <Label className="grid gap-2">Service interval (days)<Input type="number" min={1} max={3650} step={1} value={interval} onChange={e => setInterval(e.target.value)} disabled={assessment.isFetching} className="w-36" /></Label>
      <Button variant="outline" disabled={!valid || assessment.isFetching} onClick={() => void assessment.refetch()}>{assessment.isFetching ? "Checking…" : "Check opportunities"}</Button>
    </div>
    <ErrorNotice error={assessment.error} />
    {assessment.isSuccess && !assessment.isFetching && <>
      <p className="text-xs text-muted-foreground">Assessed {new Date(assessment.data.assessedAt).toLocaleString()}. Refresh before acting.</p>
      {assessment.data.opportunities.length === 0 && <p className="text-sm">No verified completed services with an active catalogue service.</p>}
      {assessment.data.opportunities.map(item => <article key={item.serviceId} className="space-y-1 rounded-md border p-3">
        <p className="font-medium break-words">{item.serviceName}</p>
        <p className="text-sm">Last completed: {item.lastCompletedAt ? new Date(item.lastCompletedAt).toLocaleDateString() : "Unknown"}</p>
        <p className="text-sm">{rebookingLabels[item.status] ?? "Needs review"}</p>
        {item.status === "due_for_review" && <p className="text-sm text-muted-foreground">Check current consent, complaints, recovery and contact restrictions before preparing an approved follow-up.</p>}
      </article>)}
      {assessment.data.truncated && <p role="status" className="text-sm">Showing the first 100 services; more may exist.</p>}
      <p className="text-xs text-muted-foreground">Internal assessment only. Nothing has been sent, scheduled or approved.</p>
    </>}
  </Section>;
}
function Directory({ companyId, role }: { companyId: string; role: string | null }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [customerEditor, setCustomerEditor] = useState<"new" | "edit" | null>(null);
  const [propertyEditor, setPropertyEditor] = useState<"new" | Property | null>(null);
  const [confirm, setConfirm] = useState<{ label: string; change: Change } | null>(null);
  const key = ["customer-directory", companyId] as const;
  const list = useQuery({ queryKey: [...key, "list", search], queryFn: async () => scopedRows((await read<{ data: Customer[] }>(customerSearchPath(search))).data, companyId), retry: false });
  const detail = useQuery({
    queryKey: [...key, "detail", selected], enabled: selected !== null, retry: false,
    queryFn: async () => {
      if (!selected) throw new Error("Select a customer");
      const { data } = await read<{ data: CustomerDetail & { rebookingEnabled?: boolean } }>(customerPath(selected));
      scopedRows([data], companyId);
      if (data.id !== selected || scopedRows(data.properties, companyId).some(p => p.clientId !== selected)) throw new Error("Customer changed. Reload the workspace.");
      return data;
    },
  });
  const change = useMutation({
    mutationFn: async (op: Change) => (await apiRequest(op.method, op.path, op.body, { expectedCompanyId: companyId })).json() as Promise<{ data?: unknown }>,
    onSuccess: async (result, op) => {
      op.after?.(result.data);
      setCustomerEditor(null); setPropertyEditor(null); setConfirm(null);
      await queryClient.invalidateQueries({ queryKey: key });
    },
    retry: false,
  });
  const busy = change.isPending;
  const current = detail.isSuccess ? detail.data : null;
  const select = (id: string | null) => { change.reset(); setSelected(id); setCustomerEditor(null); setPropertyEditor(null); setConfirm(null); };
  const run = (op: Change) => { if (!busy) change.mutate(op); };
  const remove = (label: string, op: Change) => { change.reset(); setConfirm({ label, change: op }); };
  return <div className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-semibold">Customers</h1><p className="text-muted-foreground">Manage your customers and their service properties in one place.</p></div>
      <Button disabled={busy} onClick={() => { select(null); setCustomerEditor("new"); }}>Add customer</Button></header>
    <ErrorNotice error={change.error} />
    {confirm && <Card className="space-y-3 border-destructive p-4" role="alertdialog" aria-label="Confirm deletion">
      <p>Delete {confirm.label}? This cannot be undone. Records in use may not be deleted.</p>
      <div className="flex gap-2"><Button variant="destructive" disabled={busy} onClick={() => run(confirm.change)}>Confirm delete</Button><Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>Cancel</Button></div>
    </Card>}
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(16rem,1fr)_minmax(0,2fr)]">
      <Section title="Customer directory">
        <Label className="grid gap-2">Search customers<Input className="h-11" value={search} onChange={e => setSearch(e.target.value)} maxLength={120} placeholder="Name, email or phone" /></Label>
        {list.isLoading && <p role="status">Loading customers…</p>}
        <ErrorNotice error={list.error} />
        {list.isError && <Button variant="outline" onClick={() => void list.refetch()}>Try again</Button>}
        {list.isSuccess && <div className="space-y-2">
          {list.data.length === 0 && <p className="text-sm text-muted-foreground">No matching customers.</p>}
          {list.data.map(row => <button type="button" key={row.id} aria-pressed={selected === row.id} disabled={busy} onClick={() => select(row.id)} className={"block w-full rounded-md border p-3 text-left hover:bg-muted " + (selected === row.id ? "border-primary bg-muted" : "")}>
            <span className="block font-medium break-words">{row.name}</span><span className="block text-sm text-muted-foreground break-words">{row.email || row.phone || "No contact details"}</span>
          </button>)}
          {list.data.length === 100 && <p className="text-xs text-muted-foreground">Showing up to 100 results. Refine your search to find other customers.</p>}
        </div>}
      </Section>
      <div className="space-y-5">
        {customerEditor === "new" && <Section title="New customer"><CustomerForm initial={emptyCustomer()} busy={busy} save={fields => run({ method: "POST", path: customersPath, body: customerPayload(fields), after: data => {
          const row = data as Customer; if (row?.companyId === companyId && row.id) setSelected(row.id);
        } })} cancel={() => setCustomerEditor(null)} /></Section>}
        {selected && detail.isLoading && <p role="status">Loading customer…</p>}
        {selected && <ErrorNotice error={detail.error} />}
        {current && <><Section title={current.name}>
          {customerEditor === "edit" ? <CustomerForm key={current.id} initial={customerFields(current)} busy={busy} save={fields => run({ method: "PATCH", path: customerPath(current.id), body: customerPayload(fields) })} cancel={() => setCustomerEditor(null)} />
          : <><dl className="grid gap-2 text-sm"><dt className="font-medium">Email</dt><dd className="break-words">{current.email || "—"}</dd><dt className="font-medium">Phone</dt><dd>{current.phone || "—"}</dd><dt className="font-medium">Notes</dt><dd className="whitespace-pre-wrap break-words">{current.notes || "—"}</dd></dl>
            <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => setCustomerEditor("edit")}>Edit customer</Button>
            {canRemoveCustomer(role) && <Button variant="outline" disabled={busy} onClick={() => remove(current.name, { method: "DELETE", path: customerPath(current.id), after: () => setSelected(null) })}>Delete customer</Button>}</div></>}
        </Section>
        {canRemoveCustomer(role) && current.rebookingEnabled === true && <RebookingSection key={current.id} companyId={companyId} clientId={current.id} />}
        <Section title="Service properties">
          <Button disabled={busy} onClick={() => setPropertyEditor("new")}>Add property</Button>
          {propertyEditor && <PropertyForm key={propertyEditor === "new" ? "new" : propertyEditor.id} initial={propertyEditor === "new" ? emptyProperty() : propertyFields(propertyEditor)} busy={busy} save={fields => run({ method: propertyEditor === "new" ? "POST" : "PATCH", path: propertiesPath(current.id, propertyEditor === "new" ? undefined : propertyEditor.id), body: propertyPayload(fields) })} cancel={() => setPropertyEditor(null)} />}
          {current.properties.length === 0 && <p className="text-sm text-muted-foreground">No service properties yet.</p>}
          {current.properties.map(property => <article key={property.id} className="space-y-2 rounded-md border p-3">
            <h3 className="font-medium break-words">{property.name || property.address}</h3>
            <p className="text-sm break-words">{[property.address, property.city, property.state, property.zip].filter(Boolean).join(", ")}</p>
            {property.notes && <p className="text-sm whitespace-pre-wrap break-words text-muted-foreground">{property.notes}</p>}
            <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => setPropertyEditor(property)}>Edit property</Button>
            {canRemoveCustomer(role) && <Button variant="outline" disabled={busy} onClick={() => remove(property.name || property.address, { method: "DELETE", path: propertiesPath(current.id, property.id) })}>Delete property</Button>}</div>
          </article>)}
        </Section></>}
        {!selected && !customerEditor && <Section title="Customer details"><p className="text-muted-foreground">Select a customer or add a new one.</p></Section>}
      </div>
    </div>
  </div>;
}
export default function CustomersPage() {
  const companies = useQuery({ queryKey: ["/api/auth/companies"], queryFn: () => read<CompanyList>("/api/auth/companies"), retry: false, refetchOnMount: "always" });
  if (companies.isPending) return <p role="status">Checking your company…</p>;
  if (companies.isError) return <div className="space-y-3"><ErrorNotice error={companies.error} /><Button onClick={() => void companies.refetch()}>Try again</Button></div>;
  const active = companies.data?.companies.find(c => c.id === companies.data?.activeCompanyId);
  if (!active || !["owner","admin","member"].includes(active.role ?? "")) return <p role="alert">Select a company with an active membership to manage customers.</p>;
  return <Directory key={active.id} companyId={active.id} role={active.role} />;
}
