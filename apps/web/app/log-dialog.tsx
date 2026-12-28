"use client";

import { Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api, errorText, formatDay, localDateKey, localTimezone, toast, type LogRequest } from "./client";
import { Dialog, ErrorLine } from "./ui";

type Entry = {
  id: string; occurredOn: string; happenedAt: string; site?: string; weight?: number; weightUnit?: "lb" | "kg"; feeling?: number; note?: string;
};
type Log = {
  fields: Array<"site" | "weight" | "feeling">; logs: Entry[]; sites: string[]; lastSite?: string; lastWeight?: number; weightUnit?: "lb" | "kg";
  rounds: Array<{ id: string; occurredOn: string; steps: Array<{ id: string; title: string; checkedAt?: string }> }>;
};
type Form = { time: string; site: string; weight: string; unit: "lb" | "kg"; feeling: number | undefined; note: string };

const usualSites = ["Left stomach", "Right stomach", "Left thigh", "Right thigh", "Left arm", "Right arm"];
export const feelings = ["Bad", "Not great", "OK", "Good", "Great"];
const clockOf = (iso: string) => {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};
const shownTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** Details of one time a routine was done, with the earlier ones underneath. */
export function LogDialog({ request, onClose }: { request: LogRequest; onClose: () => void }) {
  const path = `/v1/items/${request.itemId}/log`;
  const [log, setLog] = useState<Log>();
  const [day, setDay] = useState(request.day ?? localDateKey());
  const [form, setForm] = useState<Form>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState(request.day !== undefined);
  const set = (patch: Partial<Form>) => setForm((current) => current && { ...current, ...patch });

  useEffect(() => { api<Log>(path).then(setLog).catch((caught) => setError(errorText(caught))); }, [path]);
  useEffect(() => {
    if (!log) return;
    const entry = log.logs.find((candidate) => candidate.occurredOn === day);
    setForm({
      time: entry ? clockOf(entry.happenedAt) : day === localDateKey() ? clockOf(new Date().toISOString()) : "12:00",
      site: entry?.site ?? "", weight: entry?.weight === undefined ? "" : String(entry.weight), unit: entry?.weightUnit ?? log.weightUnit ?? "lb",
      feeling: entry?.feeling, note: entry?.note ?? ""
    });
  }, [log, day]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form || !log) return;
    setBusy(true);
    setError(undefined);
    try {
      await api(`${path}/${day}`, "PUT", {
        timezone: localTimezone(), time: form.time, site: form.site, note: form.note, feeling: form.feeling ?? null,
        weight: form.weight ? Number(form.weight) : null, ...(form.weight ? { weightUnit: form.unit } : {})
      });
      toast("Details saved");
      onClose();
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }
  async function remove(entry: Entry) {
    try { setLog(await api<Log>(`${path}/${entry.occurredOn}`, "DELETE")); } catch (caught) { setError(errorText(caught)); }
  }

  const last = log?.logs.find((entry) => entry.site && entry.occurredOn < day);
  const sites = [...new Set([...usualSites, ...(log?.sites ?? [])])];
  const wants = (field: "site" | "weight" | "feeling") => log?.fields.includes(field) || log?.logs.some((entry) => entry[field] !== undefined);
  // The day being filled in is above, so it is not listed again.
  const earlier = log?.logs.filter((entry) => !open || entry.occurredOn !== day) ?? [];
  const label = "block text-sm font-medium text-stone-700";
  return (
    <Dialog title={request.title} onClose={onClose} wide>
      <ErrorLine error={error} />
      {!log && !error ? <p className="text-[15px] text-stone-600">Loading…</p> : null}
      {log && form && open ? (
        <form onSubmit={(event) => void save(event)} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={label}>Day<input type="date" required max={localDateKey()} value={day} onChange={(event) => { if (event.target.value) setDay(event.target.value); }} className="field" /></label>
            <label className={label}>Time<input type="time" required value={form.time} onChange={(event) => set({ time: event.target.value })} className="field" /></label>
          </div>
          {wants("site") ? (
            <fieldset>
              <legend className="text-sm font-medium text-stone-700">Where {last ? <span className="font-normal text-stone-600">(last time: {last.site}, {formatDay(last.occurredOn, { month: "short", day: "numeric" })})</span> : null}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {sites.map((site) => (
                  <button key={site} type="button" aria-pressed={form.site === site} onClick={() => set({ site: form.site === site ? "" : site })}
                    className={`min-h-10 rounded-lg border px-3 text-sm ${form.site === site ? "border-sky-700 bg-sky-100 font-semibold" : "border-stone-300 hover:bg-stone-100"}`}>{site}</button>
                ))}
              </div>
              <input aria-label="Another place" placeholder="Another place" maxLength={100} value={sites.includes(form.site) ? "" : form.site} onChange={(event) => set({ site: event.target.value })} className="field mt-2 sm:w-64" />
            </fieldset>
          ) : null}
          {wants("weight") ? (
            <div>
              <label className={label} htmlFor="log-weight">Weight {log.lastWeight ? <span className="font-normal text-stone-600">(last: {log.lastWeight} {log.weightUnit})</span> : null}</label>
              <div className="mt-1 flex gap-2">
                <input id="log-weight" type="number" step="0.1" min={1} max={2000} inputMode="decimal" value={form.weight} onChange={(event) => set({ weight: event.target.value })} className="field mt-0 w-32" />
                <select aria-label="Unit" value={form.unit} onChange={(event) => set({ unit: event.target.value as "lb" | "kg" })} className="field mt-0 w-20"><option>lb</option><option>kg</option></select>
              </div>
            </div>
          ) : null}
          {wants("feeling") ? (
            <fieldset>
              <legend className="text-sm font-medium text-stone-700">How you felt</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {feelings.map((name, index) => (
                  <button key={name} type="button" aria-pressed={form.feeling === index + 1} onClick={() => set({ feeling: form.feeling === index + 1 ? undefined : index + 1 })}
                    className={`min-h-10 rounded-lg border px-3 text-sm ${form.feeling === index + 1 ? "border-sky-700 bg-sky-100 font-semibold" : "border-stone-300 hover:bg-stone-100"}`}>{name}</button>
                ))}
              </div>
            </fieldset>
          ) : null}
          <label className={label}>Note<textarea rows={2} maxLength={5000} value={form.note} onChange={(event) => set({ note: event.target.value })} className="field h-auto py-2" /></label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="secondary-button">{request.day ? "Skip" : "Cancel"}</button>
            <button disabled={busy} className="primary-button">{busy ? "Saving…" : "Save details"}</button>
          </div>
        </form>
      ) : null}
      {log && !open ? <button type="button" className="secondary-button" onClick={() => setOpen(true)}>Add details for a day</button> : null}
      {earlier.length ? (
        <section className="mt-6">
          <h3 className="text-base font-semibold">Earlier entries</h3>
          <ul className="mt-1 divide-y divide-stone-200">
            {earlier.map((entry) => (
              <li key={entry.id} className="flex items-start gap-3 py-2.5">
                <button type="button" onClick={() => { setDay(entry.occurredOn); setOpen(true); }} className="min-w-0 flex-1 text-left">
                  <span className="block text-[15px] font-medium hover:underline">{formatDay(entry.occurredOn)}, {shownTime(entry.happenedAt)}</span>
                  <span className="block break-words text-sm text-stone-600">
                    {[entry.site, entry.weight === undefined ? undefined : `${entry.weight} ${entry.weightUnit ?? ""}`.trim(), entry.feeling ? feelings[entry.feeling - 1] : undefined, entry.note].filter(Boolean).join(" · ") || "Time only"}
                  </span>
                </button>
                <button type="button" onClick={() => void remove(entry)} aria-label={`Delete the details for ${formatDay(entry.occurredOn)}`} className="icon-button border-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {log?.rounds.length ? (
        <section className="mt-6">
          <h3 className="text-base font-semibold">Earlier checklists</h3>
          {log.rounds.map((round) => (
            <details key={round.id} className="border-b border-stone-200 py-2">
              <summary className="text-[15px]">{formatDay(round.occurredOn)} <span className="text-stone-600">{round.steps.filter((step) => step.checkedAt).length} of {round.steps.length} steps</span></summary>
              <ul className="mt-1.5 space-y-1 pl-4 text-sm text-stone-700">{round.steps.map((step) => <li key={step.id}>{step.checkedAt ? "✓" : "–"} {step.title}</li>)}</ul>
            </details>
          ))}
        </section>
      ) : null}
      {log && !open && !log.logs.length && !log.rounds.length ? <p className="mt-4 text-[15px] text-stone-600">Nothing recorded yet.</p> : null}
    </Dialog>
  );
}
