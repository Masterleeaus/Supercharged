// Read-only V25 projection. Caller must load an authorized, complete, fresh snapshot.
// The canonical lifecycle remains the only authority for completion.
import { planJobTransition } from "./job-lifecycle.mjs";

const blockers = new Map([
  ["Invalid job transition", "job_not_in_progress"],
  ["Finish all visits and complete at least one", "visits_outstanding"],
  ["Completion evidence required", "completion_evidence_missing"],
  ["Required completion criteria outstanding", "required_criteria_outstanding"],
]);

export function jobCompletionReadiness(companyId, job, snapshot, now) {
  try {
    const transition = planJobTransition(companyId, job, "completed", now, snapshot);
    return Object.freeze({ state: transition === null ? "already_completed" : "ready", blocker: null });
  } catch (error) {
    // Unexpected, invalid or cross-company snapshots fail closed. Do not expose raw errors or record details.
    const blocker = error instanceof Error ? blockers.get(error.message) : undefined;
    if (!blocker) throw new Error("Completion readiness unavailable");
    return Object.freeze({ state: "blocked", blocker });
  }
}
