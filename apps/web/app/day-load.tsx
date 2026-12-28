"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText, localDateKey, localTimezone, refreshLists, toast } from "./client";

type Load = {
  hours: { start: string; end: string }; taskMinutes: number; freeMinutes: number; guessed: number; tasks: number;
  movable: Array<{ id: string; title: string; minutes: number; dueAt?: string }>;
};

export function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round((minutes % 60) / 15) * 15;
  const whole = rest === 60 ? hours + 1 : hours;
  return `${whole}${{ 0: "", 15: "¼", 30: "½", 45: "¾", 60: "" }[rest] ?? ""} hour${whole === 1 && rest % 60 === 0 ? "" : "s"}`;
}

/** Compares what is due today with the time that is left around calendar events. */
export function DayLoad() {
  const [load, setLoad] = useState<Load>();
  const [error, setError] = useState<string>();
  const refresh = useCallback(() => {
    api<Load>(`/v1/day-load?timezone=${encodeURIComponent(localTimezone())}`).then(setLoad).catch(() => undefined);
  }, []);
  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 5 * 60_000);
    window.addEventListener("ryanos-items-refresh", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("ryanos-items-refresh", refresh); };
  }, [refresh]);
  if (!load || load.tasks === 0) return null;

  async function run(action: () => Promise<unknown>) {
    setError(undefined);
    try { await action(); refresh(); } catch (caught) { setError(errorText(caught)); }
  }
  const setDue = (id: string, dueAt: string | null) => api(`/v1/items/${id}`, "PATCH", { dueAt, timezone: localTimezone() }).then(refreshLists);
  const move = (task: Load["movable"][number]) => run(async () => {
    const tomorrow = new Date(`${localDateKey()}T12:00:00`);
    tomorrow.setDate(tomorrow.getDate() + 1);
    await setDue(task.id, tomorrow.toISOString());
    toast(`Moved to tomorrow: ${task.title}`, () => setDue(task.id, task.dueAt ?? null));
  });
  const saveHours = (patch: Partial<Load["hours"]>) => run(() => api("/v1/day-load", "PUT", { ...load.hours, ...patch }));

  const over = load.taskMinutes - load.freeMinutes;
  const widest = Math.max(load.taskMinutes, load.freeMinutes, 1);
  const bar = (label: string, minutes: number, tone: string) => (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-12 text-stone-600">{label}</span>
      <span className="h-3 flex-1 rounded bg-stone-100"><span className={`block h-3 rounded ${tone}`} style={{ width: `${(minutes / widest) * 100}%` }} /></span>
      <span className="w-20 text-right tabular-nums">{duration(minutes)}</span>
    </div>
  );
  return (
    <section aria-labelledby="load-heading">
      <h2 id="load-heading" className="text-xl font-bold tracking-tight">{over > 0 ? "Today is too full" : "Today fits"}</h2>
      <div className="mt-3 space-y-1.5">{bar("Tasks", load.taskMinutes, over > 0 ? "bg-amber-300" : "bg-sky-500")}{bar("Free", load.freeMinutes, "bg-stone-400")}</div>
      {load.guessed > 0 ? <p className="mt-2 text-sm text-stone-600">{load.guessed === load.tasks ? "The task times are guesses." : `${load.guessed} of ${load.tasks} task times are guesses.`} Add minutes to a task to make this exact.</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p> : null}
      {over > 0 && load.movable.length > 0 ? (
        <>
          <h3 className="mt-4 text-sm font-semibold text-stone-700">Easiest to move</h3>
          <ul className="divide-y divide-stone-200">
            {load.movable.map((task) => (
              <li key={task.id} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1 text-[15px]">{task.title} <span className="whitespace-nowrap text-sm text-stone-600">{duration(task.minutes)}</span></span>
                <button type="button" onClick={() => void move(task)} aria-label={`Move ${task.title} to tomorrow`} className="secondary-button shrink-0">Tomorrow</button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <details className="mt-3">
        <summary className="text-sm font-medium text-sky-800">Time I can use</summary>
        <div className="mt-2 flex items-center gap-2 text-sm">
          <input type="time" aria-label="Day starts" value={load.hours.start} onChange={(event) => { if (event.target.value) void saveHours({ start: event.target.value }); }} className="field mt-0" />
          to
          <input type="time" aria-label="Day ends" value={load.hours.end} onChange={(event) => { if (event.target.value) void saveHours({ end: event.target.value }); }} className="field mt-0" />
        </div>
      </details>
    </section>
  );
}
