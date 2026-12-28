"use client";

import { api, formatDay, localTimezone, openLog, refreshLists, toast } from "./client";

export type Scope = { id: string; name: string };
export type RoutineDay = { date: string; weekday: string; status: "completed" | "uncompleted" | "skipped" | "missed" | "deferred" | "none" };
export type Task = {
  id: string;
  kind: string;
  title: string;
  body?: string;
  status: string;
  starred: boolean;
  priority: string;
  priorityScore: number;
  progress?: { count: number };
  checklist?: { total: number; completed: number };
  dueAt?: string;
  /** A repeating task that is not due for a while. */
  hiddenUntil?: string;
  completion?: { completedToday: boolean };
  scope?: { area?: Scope; project?: Scope };
  estimateMinutes?: number;
  extras?: {
    logFields: Array<"site" | "weight" | "feeling">; keepSteps: boolean; remindAt?: string; waitingFor?: string; followUpOn?: string;
    afterItemId?: string; personId?: string; thingId?: string;
  };
  /** The unfinished task that has to be done first. */
  blockedBy?: { id: string; title: string };
  spare?: { text: string; done: number; target: number };
  recurrence?: {
    policy: { type: string; intervalDays?: number; minimumIntervalDays?: number; cron?: string; targetCount?: number; targetWindowDays?: number };
    week: { days: RoutineDay[]; completedCount: number; targetCount?: number; targetWindowDays: number };
    state?: { lastCompletedAt?: string; nextEligibleAt?: string; nextDueAt?: string };
    rule?: { basis: "completion" | "calendar" | "target"; timeOfDay?: string };
    summary?: string;
    ended?: boolean;
    remaining?: number;
  };
};

const dayKey = (iso: string) => {
  const date = new Date(iso);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};
export const dueKey = (task: Task): string | undefined => {
  const iso = task.dueAt ?? task.recurrence?.state?.nextDueAt;
  return iso ? dayKey(iso) : undefined;
};
export const doneOn = (task: Task, day: string): boolean =>
  task.status === "done" || task.completion?.completedToday === true ||
  (task.recurrence?.week.days.some((entry) => entry.date === day && entry.status === "completed") ?? false);
export const eligibleKey = (task: Task): string | undefined => {
  const recurrence = task.recurrence;
  return recurrence?.policy.minimumIntervalDays && recurrence.state?.nextEligibleAt ? dayKey(recurrence.state.nextEligibleAt) : undefined;
};
export const lastDoneKey = (task: Task): string | undefined => {
  const iso = task.recurrence?.state?.lastCompletedAt;
  return iso ? dayKey(iso) : undefined;
};

/** Weekly-or-tighter routines show a button for each of the last seven days. */
export function showsDays(task: Task): boolean {
  const recurrence = task.recurrence;
  if (!recurrence) return false;
  const { policy, week } = recurrence;
  if (policy.type === "target_frequency") return (policy.targetWindowDays ?? week.targetWindowDays) <= 7;
  if (policy.type === "completion_based") return (policy.intervalDays ?? 1) <= 7;
  if (policy.type === "minimum_interval") return (policy.minimumIntervalDays ?? 1) <= 7;
  // Fixed dates: a cron with a set day of the month is monthly or rarer.
  return !/^\S+\s+\S+\s+\d/.test(policy.cron ?? "");
}

type Updated = { item?: Task };

export async function setTaskDone(task: Task, completed: boolean): Promise<void> {
  await api<Updated>(`/v1/items/${task.id}/complete`, "POST", { completed, timezone: localTimezone() });
  refreshLists();
  if (completed) toast(`Done: ${task.title}`, () => setTaskDone(task, false));
}

export async function setRoutineDay(task: Task, day: string, completed: boolean, today: string, allowEarly = false): Promise<void> {
  const { item } = await api<Updated>(`/v1/items/${task.id}/recurrence-days/${day}`, "POST", {
    completed, allowEarly, timezone: localTimezone(), referenceDate: today
  });
  refreshLists();
  if (!completed) return;
  if (task.extras?.logFields.length) openLog({ itemId: task.id, title: task.title, day });
  const next = item && item.recurrence?.state?.nextDueAt ? dueKey(item) : undefined;
  toast(
    `${task.title}: done ${day === today ? "today" : formatDay(day)}.${next && next > today ? ` Next on ${formatDay(next)}.` : ""}`,
    () => setRoutineDay(task, day, false, today)
  );
}

export async function setStar(task: Task, starred: boolean): Promise<void> {
  await api(`/v1/items/${task.id}/star`, "POST", { starred, timezone: localTimezone() });
  refreshLists();
}

export async function restoreRecord(kind: string, id: string): Promise<void> {
  await api(`/v1/deleted/${kind}/${id}/restore`, "POST", {});
  refreshLists();
}

export async function deleteTask(task: Pick<Task, "id" | "title">): Promise<void> {
  await api(`/v1/items/${task.id}`, "DELETE", { timezone: localTimezone() });
  refreshLists();
  toast(`Deleted: ${task.title}`, () => restoreRecord("task", task.id));
}
