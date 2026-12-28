import {
  describeSpare,
  daysToSpare,
  localKey,
  localKeyToIso,
  ruleFromPolicy,
  scheduleHistory,
  type Item,
  type PersonalRecords,
  type RecordPatch,
  type RecurrenceEvent,
  type RecurrencePolicy,
  type RecurrenceState,
  type RyanStore,
  type TaskExtras
} from "@ryanos/core";
import type { ToolRegistry } from "@ryanos/ai";
import { nowIso } from "@ryanos/shared";

const homeZone = "America/Chicago";

export async function taskExtras(records: PersonalRecords, userId: string, itemId: string): Promise<TaskExtras | undefined> {
  return (await records.list(userId, "extras", { itemId }))[0];
}

export async function saveTaskExtras(
  records: PersonalRecords, userId: string, itemId: string, patch: RecordPatch<TaskExtras>
): Promise<TaskExtras> {
  const existing = (await records.list(userId, "extras", { itemId }, { includeDeleted: true }))[0]
    ?? await records.create(userId, "extras", { itemId, logFields: [], keepSteps: false });
  return (await records.update(userId, "extras", existing.id, { ...patch, deletedAt: null }))!;
}

/** The unfinished task this one waits for. A deleted or cancelled one no longer holds it back. */
export async function comesAfter(store: RyanStore, extras: TaskExtras | undefined): Promise<{ id: string; title: string } | undefined> {
  if (extras?.afterItemId === undefined) return undefined;
  const before = await store.getItem(extras.afterItemId);
  if (!before || before.deletedAt !== undefined || before.status === "done" || before.status === "cancelled") return undefined;
  return { id: before.id, title: before.title };
}

export function spareFor(policy: RecurrencePolicy, events: RecurrenceEvent[], timeZone: string, today: string) {
  const rule = ruleFromPolicy(policy);
  const target = rule ? rule.target : policy.type === "target_frequency" && policy.targetCount
    ? { count: policy.targetCount, windowDays: policy.targetWindowDays ?? 7 } : undefined;
  if (!target || (target.count === 1 && target.windowDays === 1)) return undefined;
  const value = daysToSpare({
    target: target.count,
    windowDays: target.windowDays,
    completions: scheduleHistory(events, rule?.timezone ?? timeZone).completions,
    today,
    minGapDays: rule?.minGapDays ?? policy.minimumIntervalDays,
    allowedWeekdays: rule?.allowedWeekdays
  });
  return { ...value, text: describeSpare(value) };
}

/** Clears ticked steps and records the time when a repeating task is done, and puts both back on an undo. */
export function followRoutines(options: {
  tools: ToolRegistry;
  store: RyanStore;
  records: PersonalRecords;
  onError: (error: unknown) => void;
}): void {
  const { store, records } = options;

  async function completed(event: RecurrenceEvent, day: string, zone: string, lastDay: string | undefined) {
    const extras = await taskExtras(records, event.userId, event.itemId);
    const log = (await records.list(event.userId, "log", { itemId: event.itemId, occurredOn: day }, { includeDeleted: true }))[0];
    if (log?.deletedAt !== undefined) await records.update(event.userId, "log", log.id, { deletedAt: null });
    else if (!log && extras?.logFields.length && day === localKey(nowIso(), zone)) {
      await records.create(event.userId, "log", { itemId: event.itemId, occurredOn: day, happenedAt: nowIso() });
    }
    // Filling in an older day says nothing about the round that is under way.
    if (extras?.keepSteps || lastDay !== day) return;
    const steps = await store.listItemChecklistItems({ userId: event.userId, itemId: event.itemId, limit: 200 });
    if (!steps.some((step) => step.checkedAt !== undefined)) return;
    await records.create(event.userId, "round", {
      itemId: event.itemId, occurredOn: day,
      steps: steps.map(({ id, title, checkedAt }) => ({ id, title, ...(checkedAt === undefined ? {} : { checkedAt }) }))
    });
    for (const step of steps) if (step.checkedAt !== undefined) await store.updateItemChecklistItem(step.id, { checkedAt: null });
  }

  async function undone(event: RecurrenceEvent, day: string) {
    const [log] = await records.list(event.userId, "log", { itemId: event.itemId, occurredOn: day });
    if (log) await records.update(event.userId, "log", log.id, { deletedAt: nowIso() });
    const rounds = (await records.list(event.userId, "round", { itemId: event.itemId })).filter((round) => round.restoredAt === undefined);
    const round = rounds.filter((candidate) => candidate.occurredOn === day).at(-1);
    if (!round || rounds.some((candidate) => candidate.occurredOn > day)) return;
    const now = await store.listItemChecklistItems({ userId: event.userId, itemId: event.itemId, limit: 200 });
    for (const step of round.steps) {
      if (step.checkedAt && now.some((current) => current.id === step.id && current.checkedAt === undefined)) {
        await store.updateItemChecklistItem(step.id, { checkedAt: step.checkedAt });
      }
    }
    await records.update(event.userId, "round", round.id, { restoredAt: nowIso() });
  }

  options.tools.onApplied(async (name, result) => {
    if (name !== "item.complete" && name !== "recurrence.recordEvent") return;
    const { recurrenceEvent: event, recurrenceState: state } = (result.data ?? {}) as { recurrenceEvent?: RecurrenceEvent; recurrenceState?: RecurrenceState };
    if (!event) return;
    try {
      const policy = await store.findRecurrencePolicyForItem(event.itemId);
      const zone = (policy && ruleFromPolicy(policy)?.timezone) ?? homeZone;
      const day = localKey(event.occurredAt, zone);
      if (event.eventType === "completed") await completed(event, day, zone, state?.lastCompletedAt && localKey(state.lastCompletedAt, zone));
      else if (event.eventType === "uncompleted") await undone(event, day);
    } catch (error) {
      // The completion itself is saved; a problem here must not make it look like it failed.
      options.onError(error);
    }
  });
}

/** What the phone should remind about: the day a task is due and the two after it, while it stays undone. */
export async function upcomingReminders(input: {
  store: RyanStore;
  records: PersonalRecords;
  userId: string;
  timezone: string;
  now?: string;
  /** Also list reminders from this moment on, so a phone can check that one it is about to show is still open. */
  since?: string;
  itemView: (item: Item, timezone: string, dateKey: string) => Promise<{ dueAt?: string; blockedBy?: unknown; recurrence?: { state?: RecurrenceState | undefined } }>;
}) {
  const now = input.now ?? nowIso();
  const today = localKey(now, input.timezone);
  const horizon = Date.parse(now) + 8 * 86_400_000;
  const reminders: Array<{ key: string; itemId: string; title: string; date: string; at: string; repeats: boolean }> = [];
  for (const extras of await input.records.list(input.userId, "extras")) {
    if (extras.remindAt === undefined) continue;
    const item = await input.store.getItem(extras.itemId);
    if (!item || item.deletedAt !== undefined || !["open", "active", "waiting"].includes(item.status)) continue;
    const view = await input.itemView(item, input.timezone, today);
    const due = view.dueAt ?? view.recurrence?.state?.nextDueAt;
    if (view.blockedBy !== undefined || due === undefined) continue;
    const dueDay = localKey(due, input.timezone);
    const first = dueDay > today ? dueDay : today;
    for (let offset = 0; offset < 3; offset += 1) {
      const date = new Date(Date.parse(`${first}T00:00:00.000Z`) + offset * 86_400_000).toISOString().slice(0, 10);
      const at = localKeyToIso(date, input.timezone, extras.remindAt);
      if (at <= (input.since ?? now) || Date.parse(at) > horizon) continue;
      reminders.push({ key: `${item.id}:${date}`, itemId: item.id, title: item.title, date, at, repeats: view.recurrence !== undefined });
    }
  }
  return reminders.sort((a, b) => a.at.localeCompare(b.at));
}
