/** Client contract for the quote follow-up review (#613). It reuses the shared
 * review-task checks; the server keeps authority over role, rollout and revision. */
import { checkedOverdueTask, checkedOverdueHistory, type OverdueTaskView, type OverdueHistoryRow } from "./overdue-task-settings.ts";

export const QUOTE_TASK_PATH = "/api/desk/business/smart-tasks/quote-follow-up";
export const QUOTE_HISTORY_PATH = QUOTE_TASK_PATH + "/history";
export const QUOTE_CONFIGURATION_PATH = QUOTE_TASK_PATH + "/configuration";

function fail(): never { throw new Error("Smart Task settings could not be verified. Reload before changing them."); }

export function checkedQuoteTask(payload: unknown, companyId: string): OverdueTaskView {
  return checkedOverdueTask(payload, companyId, "quote-follow-up");
}
export function checkedQuoteHistory(payload: unknown, companyId: string): OverdueHistoryRow[] {
  return checkedOverdueHistory(payload, companyId, "quote-follow-up");
}
/** A minimum change is saved only while the task is not running, against the exact revision seen. */
export function quoteMinimumPayload(confirmed: OverdueTaskView, fresh: OverdueTaskView, minimumCount: number) {
  if (JSON.stringify(confirmed) !== JSON.stringify(fresh) || fresh.taskId !== "quote-follow-up" ||
      !["not_configured", "draft", "paused"].includes(fresh.state) ||
      !Number.isInteger(minimumCount) || minimumCount < 1 || minimumCount > 1000 || minimumCount === fresh.minimumCount) return fail();
  return { minimumCount, expectedRevision: fresh.revision, confirmed: true as const };
}
