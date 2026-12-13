/**
 * Typed helpers for the follow-up schedule screen (#361).
 *
 * Server contract (server/modules/marketing/workflows/follow-up-schedule-routes.ts), admin only:
 *   GET    /api/follow-up-schedules         -> { schedules, defaults, edited }
 *   PUT    /api/follow-up-schedules/:kind   schedule -> { schedule, edited: true }
 *   DELETE /api/follow-up-schedules/:kind   -> { schedule, edited: false }
 *
 * Times are stored in hours from the anchor; the screen shows and edits whole days.
 */
import { ApiError, apiRequest } from "@/lib/queryClient";

export type FollowUpKind = "quote" | "invoice" | "lead";
export type StepKind = "reminder" | "payment_demand";

export interface FollowUpStep {
  afterHours: number;
  kind: StepKind;
}

export interface FollowUpSchedule {
  kind: FollowUpKind;
  steps: FollowUpStep[];
  escalateAfterAttempts: number;
  expireAfterHours: number | null;
}

export interface FollowUpSchedulesView {
  schedules: Record<FollowUpKind, FollowUpSchedule>;
  defaults: Record<FollowUpKind, FollowUpSchedule>;
  edited: Record<FollowUpKind, boolean>;
}

export const followUpSchedulesQueryKey = ["/api/follow-up-schedules"] as const;

export async function getFollowUpSchedules(): Promise<FollowUpSchedulesView> {
  const res = await apiRequest("GET", "/api/follow-up-schedules");
  return (await res.json()) as FollowUpSchedulesView;
}

export async function saveFollowUpSchedule(schedule: FollowUpSchedule): Promise<FollowUpSchedule> {
  const { steps, escalateAfterAttempts, expireAfterHours } = schedule;
  const res = await apiRequest("PUT", `/api/follow-up-schedules/${schedule.kind}`, { steps, escalateAfterAttempts, expireAfterHours });
  return ((await res.json()) as { schedule: FollowUpSchedule }).schedule;
}

export async function resetFollowUpSchedule(kind: FollowUpKind): Promise<FollowUpSchedule> {
  const res = await apiRequest("DELETE", `/api/follow-up-schedules/${kind}`);
  return ((await res.json()) as { schedule: FollowUpSchedule }).schedule;
}

/** Hours to whole days for display; anything under a day shows as 1. */
export function hoursToDays(hours: number): number {
  return Math.max(1, Math.round(hours / 24));
}

export function daysToHours(days: number): number {
  return Math.round(days) * 24;
}

/** The server's plain message and the list of problems, never a raw code. */
export function scheduleErrorText(err: unknown): { message: string; errors: string[] } {
  if (err instanceof ApiError) {
    const data = (err.data ?? {}) as { message?: unknown; errors?: unknown };
    const errors = Array.isArray(data.errors) ? data.errors.filter((e): e is string => typeof e === "string") : [];
    if (typeof data.message === "string") return { message: data.message, errors };
  }
  return { message: "Something went wrong. Please try again.", errors: [] };
}
