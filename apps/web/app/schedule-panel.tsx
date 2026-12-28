"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorText, localDateKey } from "./client";

type Entry = { id: string; title: string; startAt: string; endAt: string; status: string; allDay?: boolean };

/** Today's events with any drafted time blocks between them. Hidden until a calendar is connected. */
export function SchedulePanel() {
  const [entries, setEntries] = useState<Array<Entry & { draft: boolean }>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    const status = await api<{ configured: boolean; settings: { enabled: boolean } }>("/v1/integrations/calendar");
    if (!status.configured || !status.settings.enabled) return;
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setDate(to.getDate() + 1);
    const range = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
    const [calendar, plan] = await Promise.all([
      api<{ events: Entry[] }>(`/v1/calendar/events?${range}`),
      api<{ blocks: Entry[] }>(`/v1/calendar/plans?date=${localDateKey()}`)
    ]);
    setEntries([
      ...calendar.events.filter((event) => event.status !== "cancelled").map((event) => ({ ...event, draft: false })),
      ...plan.blocks.filter((block) => block.status !== "removed" && block.status !== "published").map((block) => ({ ...block, draft: true }))
    ].sort((a, b) => a.startAt.localeCompare(b.startAt)));
  }, []);
  useEffect(() => { void load().catch((caught) => setError(errorText(caught))); }, [load]);

  async function plan() {
    setBusy(true);
    setError(undefined);
    try { await api("/v1/calendar/plans/generate", "POST", { date: localDateKey() }); await load(); }
    catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  if (!entries && !error) return null;
  return (
    <section aria-labelledby="schedule-heading">
      <div className="flex items-baseline justify-between"><h2 id="schedule-heading" className="text-xl font-bold tracking-tight">Schedule</h2><Link href="/calendar" className="text-sm font-medium text-sky-800">Open calendar</Link></div>
      {error ? <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p> : null}
      {entries?.length === 0 ? <p className="mt-2 text-[15px] text-stone-600">Nothing on the calendar today.</p> : null}
      <ol className="mt-3 space-y-1">
        {entries?.map((entry) => (
          <li key={`${entry.draft}:${entry.id}`} className="grid grid-cols-[4.75rem_1fr] gap-3">
            <span className="pt-2 text-sm text-stone-600">{entry.allDay ? "All day" : new Date(entry.startAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
            <span className={`rounded-lg px-3 py-2 text-[15px] ${entry.draft ? "border border-dashed border-stone-400 text-stone-700" : "bg-sky-100 font-medium text-sky-950"}`}>{entry.title}{entry.draft ? <span className="block text-sm text-stone-600">Suggested time</span> : null}</span>
          </li>
        ))}
      </ol>
      <button type="button" disabled={busy} onClick={() => void plan()} className="secondary-button mt-3">{busy ? "Planning…" : "Fit tasks into my day"}</button>
    </section>
  );
}
