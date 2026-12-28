"use client";

import { useEffect, useState } from "react";
import type { ScheduleRule } from "@ryanos/core";
import { api, errorText, formatDay, localDateKey, localTimezone } from "./client";

export type RuleDraft = Omit<ScheduleRule, "version">;
type Unit = NonNullable<ScheduleRule["every"]>["unit"];
type Weekday = NonNullable<ScheduleRule["weekdays"]>[number];

const weekdays: Array<[Weekday, string, string]> = [
  ["MO", "Mo", "Monday"], ["TU", "Tu", "Tuesday"], ["WE", "We", "Wednesday"], ["TH", "Th", "Thursday"],
  ["FR", "Fr", "Friday"], ["SA", "Sa", "Saturday"], ["SU", "Su", "Sunday"]
];
const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const bases = [
  ["completion", "Some time after I last did it", "Do it late, and the next one moves later too."],
  ["calendar", "On set dates", "Same days every time, whenever the last one was done."],
  ["target", "A number of times", "Any days you like, such as 3 times in 7 days."]
] as const;

export const newRule = (): RuleDraft => ({
  basis: "completion", every: { count: 1, unit: "week" }, ifMissed: "stay_due", startDate: localDateKey(), timezone: localTimezone()
});
/** The case this editor was built for: the next dose always counts from the last real one. */
const weeklyDose = (): RuleDraft => ({ ...newRule(), every: { count: 7, unit: "day" }, minGapDays: 7 });

const without = <K extends keyof RuleDraft>(rule: RuleDraft, ...keys: K[]): RuleDraft =>
  Object.fromEntries(Object.entries(rule).filter(([key]) => !(keys as string[]).includes(key))) as RuleDraft;

function NumberField({ value, onChange, label, max = 366 }: { value: number; onChange: (value: number) => void; label: string; max?: number }) {
  // Text is kept separately so the box can be empty while typing.
  const [text, setText] = useState(String(value));
  useEffect(() => { setText((current) => Number(current) === value ? current : String(value)); }, [value]);
  return (
    <input
      type="number" min={1} max={max} aria-label={label} value={text} className="field mt-0 inline-block h-10 w-20"
      onChange={(event) => { setText(event.target.value); const next = Number(event.target.value); if (Number.isInteger(next) && next >= 1 && next <= max) onChange(next); }}
      onBlur={() => setText(String(value))}
    />
  );
}

function WeekdayPicker({ value, onChange, label }: { value: Weekday[]; onChange: (value: Weekday[]) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {weekdays.map(([key, short, name]) => {
        const on = value.includes(key);
        return (
          <button key={key} type="button" aria-pressed={on} aria-label={name} onClick={() => onChange(on ? value.filter((day) => day !== key) : [...value, key])}
            className={`h-10 w-10 rounded-full border text-sm font-semibold ${on ? "border-sky-700 bg-sky-700 text-white" : "border-stone-300 text-stone-700 hover:bg-stone-100"}`}>{short}</button>
        );
      })}
    </div>
  );
}

export function RepeatEditor({ rule, onChange, onWeeklyDose, itemId, onValid }: {
  rule: RuleDraft; onChange: (rule: RuleDraft) => void; onWeeklyDose: () => void; itemId?: string | undefined; onValid: (valid: boolean) => void;
}) {
  const [preview, setPreview] = useState<{ summary: string; next: string[] }>();
  const [error, setError] = useState<string>();
  const set = (patch: Partial<RuleDraft>) => onChange({ ...rule, ...patch });
  const every = rule.every ?? { count: 1, unit: "week" as Unit };
  const text = JSON.stringify(rule);

  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(() => {
      api<{ summary: string; next: string[] }>("/v1/schedule/preview", "POST", { rule: JSON.parse(text), ...(itemId ? { itemId } : {}) })
        .then((result) => { if (current) { setPreview(result); setError(undefined); onValid(true); } })
        .catch((caught) => { if (current) { setError(errorText(caught)); onValid(false); } });
    }, 200);
    return () => { current = false; window.clearTimeout(timer); };
  }, [text, itemId, onValid]);

  function changeBasis(basis: RuleDraft["basis"]) {
    const kept = without(rule, "weekdays", "monthDay", "nthWeekday", "target", "every");
    onChange(basis === "target"
      ? { ...kept, basis, target: { count: 3, windowDays: 7 } }
      : { ...kept, basis, every: basis === "calendar" && every.unit === "day" && every.count === 7 ? { count: 1, unit: "week" } : every });
  }

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="sr-only">How it repeats</legend>
        <div className="space-y-1">
          {bases.map(([value, title, detail]) => (
            <label key={value} className={`flex cursor-pointer gap-3 rounded-lg px-3 py-2.5 ${rule.basis === value ? "bg-sky-100" : "hover:bg-stone-100"}`}>
              <input type="radio" name="basis" checked={rule.basis === value} onChange={() => changeBasis(value)} className="mt-1 accent-sky-700" />
              <span><span className="block text-[15px] font-medium text-stone-950">{title}</span><span className="block text-sm text-stone-600">{detail}</span></span>
            </label>
          ))}
        </div>
        <button type="button" onClick={() => { onChange(weeklyDose()); onWeeklyDose(); }} className="mt-1 px-3 text-sm font-medium text-sky-800 hover:underline">Use the weekly shot setup: 7 days after the last dose, never sooner</button>
      </fieldset>

      {rule.basis === "target" ? (
        <div className="flex flex-wrap items-center gap-2 text-[15px]">
          <NumberField label="Times" value={rule.target?.count ?? 3} onChange={(count) => set({ target: { count, windowDays: rule.target?.windowDays ?? 7 } })} />
          times in any <NumberField label="Days" value={rule.target?.windowDays ?? 7} onChange={(windowDays) => set({ target: { count: rule.target?.count ?? 3, windowDays } })} /> days
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[15px]">
            {rule.basis === "calendar" ? "Every" : null}
            <NumberField label="How many" value={every.count} onChange={(count) => set({ every: { ...every, count } })} />
            <select aria-label="Unit" value={every.unit} className="field mt-0 h-10 w-auto"
              onChange={(event) => onChange({ ...without(rule, "weekdays", "monthDay", "nthWeekday"), every: { ...every, unit: event.target.value as Unit } })}>
              {(["day", "week", "month", "year"] as const).map((unit) => <option key={unit} value={unit}>{unit}{every.count === 1 ? "" : "s"}</option>)}
            </select>
            {rule.basis === "completion" ? "after the last time" : null}
          </div>
          {rule.basis === "calendar" && every.unit === "week" ? (
            <WeekdayPicker label="Days of the week" value={rule.weekdays ?? []} onChange={(value) => onChange(value.length ? { ...rule, weekdays: value } : without(rule, "weekdays"))} />
          ) : null}
          {rule.basis === "calendar" && every.unit === "month" ? (
            <div className="flex flex-wrap items-center gap-2 text-[15px]">
              On the
              <select aria-label="Day of the month" className="field mt-0 h-10 w-auto"
                value={rule.nthWeekday ? `nth:${rule.nthWeekday.nth}` : String(rule.monthDay ?? Number(rule.startDate.slice(8)))}
                onChange={(event) => {
                  const value = event.target.value;
                  const base = without(rule, "monthDay", "nthWeekday");
                  onChange(value.startsWith("nth:")
                    ? { ...base, nthWeekday: { nth: Number(value.slice(4)) as 1, weekday: rule.nthWeekday?.weekday ?? "MO" } }
                    : { ...base, monthDay: Number(value) });
                }}>
                {Array.from({ length: 31 }, (_, index) => <option key={index} value={index + 1}>day {index + 1}</option>)}
                <option value="-1">last day</option>
                {[["1", "first"], ["2", "second"], ["3", "third"], ["4", "fourth"], ["-1", "last"]].map(([nth, name]) => <option key={name} value={`nth:${nth}`}>{name} weekday…</option>)}
              </select>
              {rule.nthWeekday ? (
                <select aria-label="Weekday" className="field mt-0 h-10 w-auto" value={rule.nthWeekday.weekday} onChange={(event) => set({ nthWeekday: { ...rule.nthWeekday!, weekday: event.target.value as Weekday } })}>
                  {weekdays.map(([key, , name]) => <option key={key} value={key}>{name}</option>)}
                </select>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      <div>
        <label className="flex items-center gap-2.5 text-[15px] font-medium">
          <input type="checkbox" className="h-4 w-4 accent-sky-700" checked={rule.minGapDays !== undefined}
            onChange={(event) => onChange(event.target.checked ? { ...rule, minGapDays: rule.basis === "completion" && every.unit === "day" ? every.count : rule.basis === "completion" && every.unit === "week" ? every.count * 7 : 1 } : without(rule, "minGapDays"))} />
          Never sooner than a set number of days
        </label>
        {rule.minGapDays !== undefined ? (
          <p className="mt-2 pl-7 text-[15px]"><NumberField label="Minimum days apart" max={3650} value={rule.minGapDays} onChange={(minGapDays) => set({ minGapDays })} /> days after the last time. RyanOS asks before recording one early.</p>
        ) : null}
      </div>

      <details>
        <summary className="text-[15px] font-medium text-sky-800">More choices</summary>
        <div className="mt-4 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-stone-700">Starts
              <input type="date" required value={rule.startDate} onChange={(event) => { if (event.target.value) set({ startDate: event.target.value }); }} className="field mt-1" />
            </label>
            <label className="text-sm font-medium text-stone-700">Time of day
              <input type="time" value={rule.timeOfDay ?? ""} onChange={(event) => onChange(event.target.value ? { ...rule, timeOfDay: event.target.value } : without(rule, "timeOfDay"))} className="field mt-1" />
            </label>
            <label className="text-sm font-medium text-stone-700">Ends
              <select className="field mt-1" value={rule.endDate ? "date" : rule.endAfterCount ? "count" : "never"}
                onChange={(event) => {
                  const base = without(rule, "endDate", "endAfterCount");
                  onChange(event.target.value === "date" ? { ...base, endDate: rule.startDate } : event.target.value === "count" ? { ...base, endAfterCount: 10 } : base);
                }}>
                <option value="never">Never</option><option value="date">On a date</option><option value="count">After a number of times</option>
              </select>
            </label>
            {rule.endDate ? <label className="text-sm font-medium text-stone-700">End date<input type="date" min={rule.startDate} value={rule.endDate} onChange={(event) => { if (event.target.value) set({ endDate: event.target.value }); }} className="field mt-1" /></label> : null}
            {rule.endAfterCount ? <div className="text-sm font-medium text-stone-700"><span className="mb-1 block">Times</span><NumberField label="Number of times" max={10_000} value={rule.endAfterCount} onChange={(endAfterCount) => set({ endAfterCount })} /></div> : null}
            {rule.basis === "calendar" ? (
              <label className="text-sm font-medium text-stone-700">If I miss one
                <select className="field mt-1" value={rule.ifMissed} onChange={(event) => set({ ifMissed: event.target.value as RuleDraft["ifMissed"] })}>
                  <option value="stay_due">Keep it due until it’s done</option><option value="skip">Skip it and wait for the next</option>
                </select>
              </label>
            ) : null}
          </div>
          <div><p className="mb-2 text-sm font-medium text-stone-700">Only on these days, moving forward if it lands on another</p>
            <WeekdayPicker label="Allowed days" value={rule.allowedWeekdays ?? []} onChange={(value) => onChange(value.length ? { ...rule, allowedWeekdays: value } : without(rule, "allowedWeekdays"))} />
          </div>
          <div><p className="mb-2 text-sm font-medium text-stone-700">Only in these months</p>
            <div className="flex flex-wrap gap-1.5">
              {months.map((name, index) => {
                const chosen = rule.activeMonths ?? [];
                const on = chosen.includes(index + 1);
                return <button key={name} type="button" aria-label={name} aria-pressed={on} onClick={() => {
                  const value = on ? chosen.filter((month) => month !== index + 1) : [...chosen, index + 1];
                  onChange(value.length ? { ...rule, activeMonths: value } : without(rule, "activeMonths"));
                }} className={`h-9 rounded-lg border px-2.5 text-sm font-medium ${on ? "border-sky-700 bg-sky-700 text-white" : "border-stone-300 text-stone-700 hover:bg-stone-100"}`}>{name.slice(0, 3)}</button>;
              })}
            </div>
          </div>
        </div>
      </details>

      <div aria-live="polite" className="rounded-lg bg-stone-100 px-4 py-3">
        {error ? <p className="text-[15px] text-rose-700">{error}</p> : preview ? (
          <>
            <p className="text-[15px] font-medium text-stone-950">{preview.summary}</p>
            <p className="mt-1 text-sm text-stone-700">{preview.next.length ? `If each is done on time: ${preview.next.map((day) => formatDay(day)).join(", ")}` : "No more dates. This schedule has ended."}</p>
          </>
        ) : <p className="text-sm text-stone-600">Working out the dates…</p>}
      </div>
    </div>
  );
}
