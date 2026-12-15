// UI eligibility hints only. The server rechecks membership, lifecycle and full evidence.
export const jobsPath = "/api/desk/business/jobs";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type Staff = { id: string; name: string; companyId: string; role: "owner" | "admin" | "member" };
export function staffSearchPath(search: string, offset = 0) {
  const term = search.trim();
  if (term.length > 100 || !Number.isInteger(offset) || offset < 0 || offset > 100000) throw new Error("Invalid staff search.");
  return "/api/desk/business/staff?search=" + encodeURIComponent(term) + "&limit=100&offset=" + offset;
}
export function eligibleStaff(rows: unknown, companyId: string): Staff[] {
  if (!Array.isArray(rows) || rows.some(s => !s || s.companyId !== companyId || typeof s.id !== "string" ||
    !UUID.test(s.id) || s.id !== s.id.toLowerCase() || typeof s.name !== "string" ||
    !["owner", "admin", "member"].includes(s.role)) || new Set(rows.map(s => s.id)).size !== rows.length) {
    throw new Error("Staff directory changed. Reload the current company.");
  }
  return rows;
}
export function selectedStaffAssignment(rows: Staff[], id: string) {
  if (!rows.some(s => s.id === id)) throw new Error("Select an active staff member from the current results.");
  return assignmentPayload(id);
}
export type JobStatus = "draft" | "scheduled" | "in_progress" | "completed" | "cancelled";
export type VisitStatus = "scheduled" | "arrived" | "in_progress" | "completed" | "cancelled";
export type Job = { id: string; companyId: string; clientId: string; propertyId: string | null; title: string; status: JobStatus; totalCents: number; currency: string | null; completedAt: string | null };
export type Visit = { id: string; companyId: string; workOrderId: string; assignedUserId: string | null; status: VisitStatus; scheduledStart: string; scheduledEnd: string; arrivedAt: string | null; completedAt: string | null; techNotes: string | null };
export function jobPath(id: string, action: "status" | "visits") {
  if (!UUID.test(id)) throw new Error("Invalid job identifier");
  return jobsPath + "/" + id + "/" + action;
}
export function visitPath(job: string, visit: string, action: "assignment" | "status") {
  if (!UUID.test(visit)) throw new Error("Invalid visit identifier");
  return jobPath(job, "visits") + "/" + visit + "/" + action;
}
export function assignmentPayload(userId: string) {
  const id = userId.trim().toLowerCase();
  if (!UUID.test(id)) throw new Error("Enter a valid staff user ID.");
  return { userId: id };
}
export function visitInterval(start: string, end: string) {
  const a = new Date(start), b = new Date(end);
  if (!Number.isFinite(a.getTime()) || !Number.isFinite(b.getTime()) || b <= a) throw new Error("Choose a valid start and later end time.");
  return { start: a.toISOString(), end: b.toISOString() };
}
export function visitStatusPayload(status: Exclude<VisitStatus,"scheduled">, note = "") {
  if (!["arrived","in_progress","completed","cancelled"].includes(status)) throw new Error("Invalid visit status.");
  if (status === "completed") {
    const completionNote = note.trim();
    if (!completionNote || completionNote.length > 4000) throw new Error("Enter completion evidence (1–4000 characters).");
    return { status, completionNote };
  }
  return { status };
}
export const jobClosed = (status: JobStatus) => status === "completed" || status === "cancelled";
export function visitActions(job: JobStatus, visit: Pick<Visit,"status"|"assignedUserId">): Exclude<VisitStatus,"scheduled">[] {
  if (jobClosed(job) || visit.status === "completed" || visit.status === "cancelled") return [];
  // Keep the parent lifecycle reachable: schedule the job before arrival and
  // start the job before finishing its last active visit.
  if (job === "draft" || !visit.assignedUserId) return ["cancelled"];
  if (visit.status === "scheduled") return ["arrived","cancelled"];
  if (visit.status === "arrived") return ["in_progress","cancelled"];
  return visit.status === "in_progress" ? (job === "in_progress" ? ["completed","cancelled"] : ["cancelled"]) : [];
}
export function jobActions(job: JobStatus, visits: Pick<Visit,"status"|"assignedUserId">[], completeList = true): Exclude<JobStatus,"draft">[] {
  if (jobClosed(job) || !completeList) return [];
  const actions: Exclude<JobStatus,"draft">[] = [];
  const terminal = visits.every(v=>v.status==="completed"||v.status==="cancelled");
  const recordedActivity = (v: Pick<Visit,"status"|"assignedUserId">) => ["arrived","in_progress","completed"].includes(v.status) && typeof v.assignedUserId === "string" && UUID.test(v.assignedUserId);
  if (job==="draft" && visits.some(v=>v.status==="scheduled"||recordedActivity(v))) actions.push("scheduled");
  if (job==="scheduled" && visits.some(recordedActivity)) actions.push("in_progress");
  if (job==="in_progress" && terminal && visits.some(v=>v.status==="completed")) actions.push("completed");
  if (terminal) actions.push("cancelled");
  return actions;
}

export type JobVisitPage = { companyId: string; jobId: string; jobStatus: JobStatus; total: number; offset: number; rows: Visit[]; actions: Exclude<JobStatus,"draft">[] };
export function jobVisitPagePath(id: string, offset = 0) {
  if (!UUID.test(id) || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000 || offset % 100 !== 0) throw new Error("Invalid visit page.");
  return jobsPath + "/" + id + "/visit-page?offset=" + offset;
}
export function validatedJobVisitPage(value: unknown, companyId: string, jobId: string, offset: number): JobVisitPage {
  const page = value as Partial<JobVisitPage> | null;
  if (!page || page.companyId !== companyId || page.jobId !== jobId || page.offset !== offset ||
      typeof page.total !== "number" || !Number.isSafeInteger(page.total) || page.total < 0 ||
      !["draft","scheduled","in_progress","completed","cancelled"].includes(page.jobStatus ?? "") ||
      !Array.isArray(page.rows) || page.rows.length !== Math.max(0, Math.min(100, page.total - offset)) ||
      page.rows.some(v => !v || v.companyId !== companyId || v.workOrderId !== jobId || typeof v.id !== "string" || !UUID.test(v.id) ||
        !["scheduled","arrived","in_progress","completed","cancelled"].includes(v.status)) ||
      new Set(page.rows.map(v => v.id)).size !== page.rows.length ||
      !Array.isArray(page.actions) || page.actions.some(a => !["scheduled","in_progress","completed","cancelled"].includes(a)) ||
      new Set(page.actions).size !== page.actions.length) throw new Error("Visit page unavailable. Reload the job.");
  return page as JobVisitPage;
}
