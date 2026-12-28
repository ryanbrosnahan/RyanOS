import { addDaysToKey, daysBetweenKeys, weekdayKeys, weekdayOfKey, type WeekdayKey } from "./schedule-rule.js";

export type Spare = {
  /** Seven-day goals run Monday to Sunday. Other goals look back over the last N days. */
  period: "week" | "window";
  done: number;
  target: number;
  windowDays: number;
  /** Days that can still be skipped without missing the goal. Negative when it is out of reach. */
  spare: number;
  /** How many times it will fall short even if every remaining day is used. */
  short: number;
};

export function daysToSpare(input: {
  target: number;
  windowDays: number;
  completions: string[];
  today: string;
  minGapDays?: number | undefined;
  allowedWeekdays?: WeekdayKey[] | undefined;
}): Spare {
  const { target, windowDays, today } = input;
  const completions = [...new Set(input.completions)].sort();
  const weekly = windowDays === 7;
  const start = weekly ? addDaysToKey(today, -weekdayKeys.indexOf(weekdayOfKey(today))) : addDaysToKey(today, 1 - windowDays);
  const inPeriod = completions.filter((key) => key >= start && key <= today);
  const base = { period: weekly ? "week" as const : "window" as const, done: inPeriod.length, target, windowDays };
  const first = completions.includes(today) ? addDaysToKey(today, 1) : today;

  if (!weekly) {
    if (inPeriod.length < target) return { ...base, spare: 0, short: 0 };
    // The goal stays met until the oldest completion it relies on drops out of the window.
    const until = addDaysToKey(inPeriod[inPeriod.length - target]!, windowDays);
    return { ...base, spare: Math.max(0, daysBetweenKeys(first, until)), short: 0 };
  }

  const end = addDaysToKey(start, 6);
  const gap = Math.max(1, input.minGapDays ?? 1);
  const last = completions.filter((key) => key <= today).at(-1);
  const usable: string[] = [];
  for (let day = first; day <= end; day = addDaysToKey(day, 1)) {
    if (last !== undefined && daysBetweenKeys(last, day) < gap) continue;
    if (input.allowedWeekdays && !input.allowedWeekdays.includes(weekdayOfKey(day))) continue;
    usable.push(day);
  }
  const needed = Math.max(0, target - inPeriod.length);
  if (needed === 0) return { ...base, spare: usable.length, short: 0 };
  // Work back from Sunday: the latest day to start that still leaves room for the rest.
  let latest: string | undefined;
  let placed = 0;
  for (const day of [...usable].reverse()) {
    if (latest !== undefined && daysBetweenKeys(day, latest) < gap) continue;
    latest = day;
    placed += 1;
    if (placed === needed) break;
  }
  if (placed < needed) return { ...base, spare: -1, short: needed - placed };
  return { ...base, spare: usable.indexOf(latest!), short: 0 };
}

export function describeSpare(value: Spare): string {
  const { done, target, spare, short, windowDays } = value;
  const progress = value.period === "week" ? `${done} of ${target} this week` : `${done} of ${target} in ${windowDays} days`;
  const days = (count: number) => `${count} more day${count === 1 ? "" : "s"}`;
  if (done >= target) return value.period === "week" ? `${progress}, goal met` : `${progress}, nothing needed for ${spare} day${spare === 1 ? "" : "s"}`;
  if (value.period === "window") return `${progress}, ${target - done} to go`;
  if (short > 0) return `${progress}, ${short} short even if you do every day left`;
  return spare === 0 ? `${progress}, no days to spare` : `${progress}, you can skip ${days(spare)}`;
}
