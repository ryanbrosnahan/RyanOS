import { z } from "zod";
import type { RecurrenceEvent, RecurrencePolicy } from "./types.js";

/**
 * Repeating-task rules a person sets up by hand.
 *
 * Everything here works on local calendar dates ("2026-12-27"), never on
 * 24-hour spans, so a dose taken at 9 PM does not make the next one late in the
 * evening a week later. Rules live in `recurrence_policies.metadata.rule`; the
 * older policy columns are still filled in so existing clients keep working.
 */
export const weekdayKeys = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type WeekdayKey = (typeof weekdayKeys)[number];

const dateKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Invalid date");
const weekdaySchema = z.enum(weekdayKeys);

function validTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const scheduleRuleSchema = z
  .object({
    version: z.literal(1).default(1),
    /** completion: counts from the last time it was done. calendar: fixed dates. target: N times per window. */
    basis: z.enum(["completion", "calendar", "target"]),
    every: z.object({ count: z.number().int().min(1).max(366), unit: z.enum(["day", "week", "month", "year"]) }).optional(),
    /** Calendar weeks: which days. */
    weekdays: z.array(weekdaySchema).max(7).optional(),
    /** Calendar months: a day number, or -1 for the last day. Short months use their last day. */
    monthDay: z.number().int().min(-1).max(31).refine((value) => value !== 0).optional(),
    /** Calendar months: for example the second Tuesday, or -1 for the last one. */
    nthWeekday: z.object({ nth: z.union([z.literal(-1), z.number().int().min(1).max(4)]), weekday: weekdaySchema }).optional(),
    target: z.object({ count: z.number().int().min(1).max(366), windowDays: z.number().int().min(1).max(366) }).optional(),
    /** Never due, and never quietly recorded, sooner than this many days after the last completion. */
    minGapDays: z.number().int().min(1).max(3650).optional(),
    /** If the due date lands on any other weekday, move forward to the next allowed one. */
    allowedWeekdays: z.array(weekdaySchema).min(1).max(7).optional(),
    /** 1-12. Outside these months the task rests. */
    activeMonths: z.array(z.number().int().min(1).max(12)).min(1).max(12).optional(),
    ifMissed: z.enum(["stay_due", "skip"]).default("stay_due"),
    startDate: dateKeySchema,
    endDate: dateKeySchema.optional(),
    endAfterCount: z.number().int().min(1).max(10_000).optional(),
    timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    timezone: z.string().refine(validTimeZone, "Unknown time zone").default("America/Chicago")
  })
  .strict()
  .superRefine((rule, ctx) => {
    const issue = (message: string, path: string) => ctx.addIssue({ code: "custom", message, path: [path] });
    if (rule.basis === "target") {
      if (!rule.target) issue("Choose how many times, and over how many days.", "target");
      else if (rule.target.count > rule.target.windowDays) issue("The goal is more than once a day.", "target");
      else if (rule.minGapDays && (rule.target.count - 1) * rule.minGapDays >= rule.target.windowDays) {
        issue("The minimum gap makes this goal impossible to reach.", "minGapDays");
      }
    } else if (!rule.every) {
      issue("Choose how often it repeats.", "every");
    }
    if (rule.basis === "calendar" && rule.every?.unit === "month" && rule.monthDay !== undefined && rule.nthWeekday) {
      issue("Choose a day of the month or a weekday, not both.", "monthDay");
    }
    if (rule.endDate && rule.endDate < rule.startDate) issue("The end date is before the start date.", "endDate");
  });

export type ScheduleRule = z.infer<typeof scheduleRuleSchema>;
export type ScheduleRuleInput = z.input<typeof scheduleRuleSchema>;

export type ScheduleHistory = { completions: string[]; skips: string[] };
export type ScheduleStatus = {
  dueKey?: string;
  /** First date the minimum gap allows. */
  eligibleKey?: string;
  lastDoneKey?: string;
  remaining?: number;
  ended: boolean;
};

const dayMs = 86_400_000;
const toMs = (key: string) => Date.parse(`${key}T00:00:00.000Z`);
const toKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const laterOf = (a: string, b: string) => (a > b ? a : b);
export const addDaysToKey = (key: string, days: number) => toKey(toMs(key) + days * dayMs);
export const daysBetweenKeys = (from: string, to: string) => Math.round((toMs(to) - toMs(from)) / dayMs);
export const weekdayOfKey = (key: string): WeekdayKey => weekdayKeys[(new Date(toMs(key)).getUTCDay() + 6) % 7]!;
const monthOfKey = (key: string) => Number(key.slice(5, 7));

function dateInMonth(year: number, monthIndex: number, day: number): string {
  const last = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return toKey(Date.UTC(year, monthIndex, day === -1 ? last : Math.min(day, last)));
}

function addMonthsToKey(key: string, months: number): string {
  const [year, month, day] = key.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(year, month - 1 + months, 1));
  return dateInMonth(first.getUTCFullYear(), first.getUTCMonth(), day);
}

function addEvery(key: string, every: NonNullable<ScheduleRule["every"]>): string {
  if (every.unit === "day") return addDaysToKey(key, every.count);
  if (every.unit === "week") return addDaysToKey(key, every.count * 7);
  return addMonthsToKey(key, every.count * (every.unit === "year" ? 12 : 1));
}

export function localKey(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(iso));
  const value = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/** The UTC instant of a local wall-clock time. Correct on both sides of a DST change. */
export function localKeyToIso(key: string, timeZone: string, time = "12:00"): string {
  const wanted = Date.parse(`${key}T${time}:00.000Z`);
  const shown = (ms: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
    }).formatToParts(new Date(ms));
    const value = (type: string) => Number(parts.find((part) => part.type === type)!.value);
    return Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"));
  };
  let result = wanted - (shown(wanted) - wanted);
  result -= shown(result) - wanted;
  return new Date(result).toISOString();
}

function monthActive(rule: ScheduleRule, key: string): boolean {
  return !rule.activeMonths || rule.activeMonths.includes(monthOfKey(key));
}

/** Calendar dates from the start date on, before any gap or weekday shift. */
function* occurrences(rule: ScheduleRule): Generator<string> {
  const every = rule.every!;
  const start = rule.startDate;
  // Bounded so a rule that matches nothing cannot spin.
  const horizon = 24_000;
  if (every.unit === "day") {
    for (let i = 0; i < horizon; i += 1) {
      const key = addDaysToKey(start, i * every.count);
      if (monthActive(rule, key)) yield key;
    }
    return;
  }
  if (every.unit === "week") {
    const days = rule.weekdays?.length ? rule.weekdays : [weekdayOfKey(start)];
    const monday = addDaysToKey(start, -weekdayKeys.indexOf(weekdayOfKey(start)));
    for (let i = 0; i < horizon / 4; i += 1) {
      for (const [index, weekday] of weekdayKeys.entries()) {
        const key = addDaysToKey(monday, i * every.count * 7 + index);
        if (days.includes(weekday) && key >= start && monthActive(rule, key)) yield key;
      }
    }
    return;
  }
  const [year, month, day] = start.split("-").map(Number) as [number, number, number];
  const step = every.count * (every.unit === "year" ? 12 : 1);
  for (let i = 0; i < 2_400; i += 1) {
    const first = new Date(Date.UTC(year, month - 1 + i * step, 1));
    const y = first.getUTCFullYear();
    const m = first.getUTCMonth();
    let key: string;
    if (rule.nthWeekday) {
      const wanted = weekdayKeys.indexOf(rule.nthWeekday.weekday);
      if (rule.nthWeekday.nth === -1) {
        const last = dateInMonth(y, m, -1);
        key = addDaysToKey(last, -((weekdayKeys.indexOf(weekdayOfKey(last)) - wanted + 7) % 7));
      } else {
        const firstKey = dateInMonth(y, m, 1);
        key = addDaysToKey(firstKey, ((wanted - weekdayKeys.indexOf(weekdayOfKey(firstKey)) + 7) % 7) + (rule.nthWeekday.nth - 1) * 7);
      }
    } else {
      key = dateInMonth(y, m, rule.monthDay ?? day);
    }
    if (key >= start && monthActive(rule, key)) yield key;
  }
}

function calendarDue(rule: ScheduleRule, handled: string[], today: string): string | undefined {
  // `current` is the newest date that has arrived; `following` holds the next ones.
  let previous: string | undefined;
  let current: string | undefined;
  const following: string[] = [];
  let beforeCurrent: string | undefined;
  for (const key of occurrences(rule)) {
    if (key <= today) {
      beforeCurrent = current;
      current = key;
    } else {
      following.push(key);
      if (following.length >= 40) break;
    }
  }
  // Doing it a little early still counts for that date, up to three days and never past the midpoint.
  const early = (key: string, prior: string | undefined) =>
    prior === undefined ? 3 : Math.min(3, Math.floor((daysBetweenKeys(prior, key) - 1) / 2));
  const isHandled = (key: string, prior: string | undefined, next: string | undefined) => {
    const from = addDaysToKey(key, -early(key, prior));
    const until = next === undefined ? undefined : addDaysToKey(next, -early(next, key));
    return handled.some((done) => done >= from && (until === undefined || done < until));
  };

  if (current !== undefined && !isHandled(current, beforeCurrent, following[0])) {
    if (rule.ifMissed === "stay_due" || current === today) return current;
  }
  previous = current;
  for (const [index, key] of following.entries()) {
    if (!isHandled(key, previous, following[index + 1])) return key;
    previous = key;
  }
  return undefined;
}

function shiftToAllowed(rule: ScheduleRule, key: string): string | undefined {
  let candidate = key;
  for (let i = 0; i < 800; i += 1) {
    if (monthActive(rule, candidate) && (!rule.allowedWeekdays || rule.allowedWeekdays.includes(weekdayOfKey(candidate)))) {
      return candidate;
    }
    candidate = addDaysToKey(candidate, 1);
  }
  return undefined;
}

export function scheduleStatus(rule: ScheduleRule, history: ScheduleHistory, today: string): ScheduleStatus {
  const completions = [...new Set(history.completions)].sort();
  const lastDoneKey = completions.at(-1);
  const status: ScheduleStatus = { ended: false };
  if (lastDoneKey !== undefined) status.lastDoneKey = lastDoneKey;
  if (rule.minGapDays && lastDoneKey !== undefined) status.eligibleKey = addDaysToKey(lastDoneKey, rule.minGapDays);

  const countSinceStart = completions.filter((key) => key >= rule.startDate).length;
  if (rule.endAfterCount !== undefined && countSinceStart >= rule.endAfterCount) return { ...status, ended: true };

  let due: string | undefined;
  if (rule.basis === "completion") {
    due = lastDoneKey === undefined ? rule.startDate : laterOf(addEvery(lastDoneKey, rule.every!), rule.startDate);
  } else if (rule.basis === "calendar") {
    due = calendarDue(rule, [...completions, ...history.skips], today);
  } else {
    const { count, windowDays } = rule.target!;
    const windowStart = addDaysToKey(today, -(windowDays - 1));
    const inWindow = completions.filter((key) => key >= windowStart && key <= today);
    status.remaining = Math.max(0, count - inWindow.length);
    due = status.remaining > 0
      ? laterOf(inWindow.includes(today) ? addDaysToKey(today, 1) : today, rule.startDate)
      : addDaysToKey(inWindow[inWindow.length - count]!, windowDays);
  }
  if (due !== undefined && status.eligibleKey !== undefined) due = laterOf(due, status.eligibleKey);
  if (due !== undefined) due = shiftToAllowed(rule, due);
  if (due === undefined || (rule.endDate !== undefined && due > rule.endDate)) return { ...status, ended: true };
  return { ...status, dueKey: due };
}

/** True when recording `dateKey` would sit closer than the minimum gap to another completion, before or after. */
export function breaksMinimumGap(rule: ScheduleRule, completions: string[], dateKey: string): boolean {
  if (!rule.minGapDays) return false;
  return completions.some((key) => key !== dateKey && Math.abs(daysBetweenKeys(key, dateKey)) < rule.minGapDays!);
}

/** The next dates, assuming each one is done on the day it is due. */
export function previewSchedule(rule: ScheduleRule, history: ScheduleHistory, today: string, count = 5): string[] {
  const completions = [...history.completions];
  const dates: string[] = [];
  let now = today;
  while (dates.length < count) {
    const { dueKey } = scheduleStatus(rule, { completions, skips: history.skips }, now);
    if (dueKey === undefined) break;
    const day = laterOf(dueKey, now);
    // A stale date is done today, which may itself fall on a day the rule rests.
    if (dates.includes(day)) break;
    dates.push(day);
    completions.push(day);
    now = addDaysToKey(day, rule.basis === "target" ? 1 : 0);
  }
  return dates;
}

export function ruleFromPolicy(policy: Pick<RecurrencePolicy, "metadata">): ScheduleRule | undefined {
  const raw = policy.metadata.rule;
  if (raw === undefined || raw === null) return undefined;
  const parsed = scheduleRuleSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

/** Local dates that count as done or skipped. The newest record for a day wins, so an undo sticks. */
export function scheduleHistory(events: RecurrenceEvent[], timeZone: string): ScheduleHistory {
  const latest = new Map<string, RecurrenceEvent>();
  for (const event of [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    latest.set(localKey(event.occurredAt, timeZone), event);
  }
  const keys = (type: RecurrenceEvent["eventType"]) =>
    [...latest].filter(([, event]) => event.eventType === type).map(([key]) => key).sort();
  return { completions: keys("completed"), skips: keys("skipped") };
}

/** Closest hand-editable rule for a schedule that was set up through chat. */
export function legacyRuleFromPolicy(policy: RecurrencePolicy, timezone: string): ScheduleRuleInput {
  const base = { startDate: localKey(policy.createdAt, timezone), timezone } as const;
  const gap = policy.minimumIntervalDays ? { minGapDays: policy.minimumIntervalDays } : {};
  if (policy.type === "target_frequency") {
    return { ...base, ...gap, basis: "target", target: { count: policy.targetCount ?? 1, windowDays: policy.targetWindowDays ?? 7 } };
  }
  if (policy.type === "fixed_schedule") {
    const [minute, hour, day] = policy.cron?.trim().split(/\s+/) ?? [];
    if (day && /^\d+$/.test(day)) {
      const timeOfDay = /^\d+$/.test(minute ?? "") && /^\d+$/.test(hour ?? "")
        ? { timeOfDay: `${hour!.padStart(2, "0")}:${minute!.padStart(2, "0")}` } : {};
      return { ...base, ...gap, ...timeOfDay, basis: "calendar", every: { count: 1, unit: "month" }, monthDay: Number(day) };
    }
    const weekdays = weekdayKeys.filter((key) =>
      (policy.preferredDays ?? []).some((value) => value.trim().slice(0, 2).toUpperCase() === key));
    return { ...base, ...gap, basis: "calendar", every: { count: 1, unit: "week" }, ...(weekdays.length ? { weekdays } : {}) };
  }
  return {
    ...base, ...gap, basis: "completion",
    every: { count: policy.intervalDays ?? policy.minimumIntervalDays ?? 7, unit: "day" }
  };
}

export type RulePolicyFields = Pick<
  RecurrencePolicy, "type" | "resetFromCompletion"
> & Partial<Pick<RecurrencePolicy, "intervalDays" | "minimumIntervalDays" | "cron" | "targetCount" | "targetWindowDays" | "preferredDays" | "preferredTime">>;

/** The older policy columns, for clients and reports that predate rules. */
export function policyFieldsForRule(rule: ScheduleRule): RulePolicyFields {
  const fields: RulePolicyFields = {
    type: rule.basis === "completion" ? "completion_based" : rule.basis === "target" ? "target_frequency" : "fixed_schedule",
    resetFromCompletion: rule.basis === "completion",
    preferredDays: rule.weekdays ?? []
  };
  if (rule.minGapDays !== undefined) fields.minimumIntervalDays = rule.minGapDays;
  if (rule.timeOfDay !== undefined) fields.preferredTime = rule.timeOfDay;
  if (rule.target) {
    fields.targetCount = rule.target.count;
    fields.targetWindowDays = rule.target.windowDays;
  }
  if (rule.basis === "completion") {
    fields.intervalDays = rule.every!.count * { day: 1, week: 7, month: 30, year: 365 }[rule.every!.unit];
  }
  return fields;
}

const weekdayNames: Record<WeekdayKey, string> = {
  MO: "Monday", TU: "Tuesday", WE: "Wednesday", TH: "Thursday", FR: "Friday", SA: "Saturday", SU: "Sunday"
};
const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const list = (values: string[]) =>
  values.length < 2 ? values.join("") : `${values.slice(0, -1).join(", ")} and ${values.at(-1)}`;
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const sortedDays = (days: WeekdayKey[]) => weekdayKeys.filter((key) => days.includes(key)).map((key) => weekdayNames[key]);

export function describeRule(rule: ScheduleRule): string {
  const parts: string[] = [];
  const every = rule.every;
  const span = every ? (every.count === 1 ? every.unit : `${every.count} ${every.unit}s`) : "";
  if (rule.basis === "completion") {
    parts.push(`${every!.count} ${every!.unit}${every!.count === 1 ? "" : "s"} after it was last done`);
  } else if (rule.basis === "target") {
    parts.push(`${rule.target!.count} time${rule.target!.count === 1 ? "" : "s"} in any ${rule.target!.windowDays} days`);
  } else {
    let text = `Every ${span}`;
    if (every!.unit === "week") text += ` on ${list(sortedDays(rule.weekdays?.length ? rule.weekdays : [weekdayOfKey(rule.startDate)]))}`;
    if (every!.unit === "month" || every!.unit === "year") {
      const month = every!.unit === "year" ? ` of ${monthNames[monthOfKey(rule.startDate) - 1]}` : "";
      if (rule.nthWeekday) {
        text += ` on the ${rule.nthWeekday.nth === -1 ? "last" : ordinal(rule.nthWeekday.nth)} ${weekdayNames[rule.nthWeekday.weekday]}${month}`;
      } else {
        const day = rule.monthDay ?? Number(rule.startDate.slice(8));
        text += day === -1 ? ` on the last day${month}` : ` on the ${ordinal(day)}${month}`;
      }
    }
    parts.push(text);
    if (rule.ifMissed === "skip") parts.push("missed dates are skipped");
  }
  if (rule.minGapDays) parts.push(`at least ${rule.minGapDays} day${rule.minGapDays === 1 ? "" : "s"} apart`);
  if (rule.allowedWeekdays && rule.allowedWeekdays.length < 7) parts.push(`only on ${list(sortedDays(rule.allowedWeekdays))}`);
  if (rule.activeMonths && rule.activeMonths.length < 12) {
    parts.push(`only in ${list([...rule.activeMonths].sort((a, b) => a - b).map((month) => monthNames[month - 1]!))}`);
  }
  if (rule.endAfterCount) parts.push(`ends after ${rule.endAfterCount} time${rule.endAfterCount === 1 ? "" : "s"}`);
  if (rule.endDate) parts.push(`ends ${rule.endDate}`);
  return parts.join(", ");
}
