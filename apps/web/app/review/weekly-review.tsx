"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText, formatDay, formatMoment, localDateKey, localTimezone, openEditor, refreshLists, toast } from "../client";
import { ErrorLine, PageHeader } from "../ui";

type Line = { id: string; title: string; dueAt?: string; updatedAt?: string; completedAt?: string };
type Review = {
  weekStart: string; completedAt?: string; notes: string; done: Line[]; lastWeekDone: number; byArea: Array<{ name: string; count: number }>;
  routines: Array<{ id: string; title: string; target?: number; days: Array<{ date: string; done: boolean }> }>;
  stuck: Line[];
  nextWeek: { events: Array<{ id: string; title: string; startAt: string; allDay: boolean }>; days: Array<{ date: string; due: number }>; due: Line[] };
  inbox: number;
};

const shift = (key: string, days: number) => new Date(Date.parse(`${key}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function WeeklyReview() {
  const [weekStart, setWeekStart] = useState<string>();
  const [review, setReview] = useState<Review>();
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const savedNotes = useRef("");
  const today = localDateKey();

  const load = useCallback(async (keepNotes = false) => {
    try {
      const result = await api<Review>(`/v1/review?timezone=${encodeURIComponent(localTimezone())}${weekStart ? `&weekStart=${weekStart}` : ""}`);
      setReview(result);
      if (!keepNotes) { setNotes(result.notes); savedNotes.current = result.notes; }
      setError(undefined);
    } catch (caught) { setError(errorText(caught)); }
  }, [weekStart]);
  useEffect(() => {
    void load();
    const refresh = () => void load(true);
    window.addEventListener("ryanos-items-refresh", refresh);
    return () => window.removeEventListener("ryanos-items-refresh", refresh);
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try { await action(); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }
  const post = (body: object) => api("/v1/review", "POST", { weekStart: review!.weekStart, ...body });
  const patch = async (id: string, body: object) => { await api(`/v1/items/${id}`, "PATCH", { ...body, timezone: localTimezone() }); refreshLists(); };
  // Leaves the buttons alone: it runs as the notes box loses focus, often because one of them is being pressed.
  async function saveNotes() {
    if (notes === savedNotes.current) return;
    try { await post({ notes }); savedNotes.current = notes; } catch (caught) { setError(errorText(caught)); }
  }
  const settle = (item: Line, message: string, body: object) => run(async () => {
    await patch(item.id, body);
    toast(message, () => run(() => patch(item.id, "status" in body ? { status: "open" } : { dueAt: item.dueAt ?? null })));
  });

  if (!review) return <><PageHeader title="Weekly review" /><ErrorLine error={error} />{error ? null : <p className="text-[15px] text-stone-600">Loading…</p>}</>;
  const weekEnd = shift(review.weekStart, 6);
  const nextMonday = shift(today, ((8 - new Date(`${today}T12:00:00Z`).getUTCDay()) % 7) || 7);
  const difference = review.done.length - review.lastWeekDone;
  const heading = "text-xl font-bold tracking-tight";

  return (
    <div className="max-w-4xl">
      <PageHeader title="Weekly review" detail={`${formatDay(review.weekStart, { month: "long", day: "numeric" })} to ${formatDay(weekEnd, { month: "long", day: "numeric" })}`}>
        <div className="flex gap-2">
          <button type="button" className="secondary-button" onClick={() => setWeekStart(shift(review.weekStart, -7))}>Week before</button>
          <button type="button" className="secondary-button" disabled={shift(review.weekStart, 7) > today} onClick={() => setWeekStart(shift(review.weekStart, 7))}>Week after</button>
        </div>
      </PageHeader>
      <ErrorLine error={error} />
      <div className="space-y-10">
        <section>
          <h2 className={heading}>{review.done.length} thing{review.done.length === 1 ? "" : "s"} finished</h2>
          <p className="mt-1 text-[15px] text-stone-600">
            {difference === 0 ? "The same as the week before." : `${Math.abs(difference)} ${difference > 0 ? "more" : "fewer"} than the week before.`}
            {review.byArea.length ? ` ${review.byArea.map((area) => `${area.name} ${area.count}`).join(", ")}.` : ""}
          </p>
          {review.done.length ? <details className="mt-2"><summary className="text-sm font-medium text-sky-800">See them</summary><ul className="mt-2 space-y-1 text-[15px] text-stone-700">{review.done.map((item) => <li key={item.id}>{item.title}{item.completedAt ? <span className="text-stone-500"> · {formatMoment(item.completedAt)}</span> : null}</li>)}</ul></details> : null}
        </section>

        {review.routines.length ? (
          <section>
            <h2 className={heading}>Routines</h2>
            <div className="relative mt-3 overflow-x-auto">
              <table className="w-full min-w-[30rem] text-[15px]">
                <thead><tr className="text-sm text-stone-600"><th className="pb-2 text-left font-normal">Routine</th>{review.routines[0]!.days.map((day) => <th key={day.date} className="w-10 pb-2 font-normal">{formatDay(day.date, { weekday: "short" })}</th>)}<th className="w-16 pb-2 text-right font-normal">Done</th></tr></thead>
                <tbody className="divide-y divide-stone-200">
                  {review.routines.map((routine) => {
                    const count = routine.days.filter((day) => day.done).length;
                    return (
                      <tr key={routine.id}>
                        <th scope="row" className="py-2 pr-3 text-left font-medium text-stone-950">{routine.title}</th>
                        {routine.days.map((day) => <td key={day.date} className="py-2 text-center">{day.done ? <span className="mx-auto flex h-6 w-6 items-center justify-center rounded-full bg-sky-700 text-white"><Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" /><span className="sr-only">Done</span></span> : <span className="mx-auto block h-6 w-6 rounded-full border border-stone-300"><span className="sr-only">Not done</span></span>}</td>)}
                        <td className="py-2 text-right tabular-nums text-stone-700">{routine.target ? `${count} of ${routine.target}` : count}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <section>
          <h2 className={heading}>Slipped or gone quiet</h2>
          <p className="mt-1 text-[15px] text-stone-600">{review.stuck.length ? "Decide once and move on. Letting go keeps the task and its history, it just stops asking." : "Nothing is stuck."}</p>
          <ul className="mt-2 divide-y divide-stone-200">
            {review.stuck.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="min-w-52 flex-1">
                  <button type="button" onClick={() => openEditor({ itemId: item.id })} className="break-words text-left text-[15.5px] font-medium text-stone-950 hover:underline">{item.title}</button>
                  <p className="text-sm text-stone-600">{item.dueAt ? `Was due ${formatDay(item.dueAt)}` : `Untouched since ${formatDay(item.updatedAt!)}`}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy} onClick={() => void settle(item, `Moved to ${formatDay(nextMonday)}`, { dueAt: new Date(`${nextMonday}T12:00:00`).toISOString() })} className="secondary-button">Next week</button>
                  {item.dueAt
                    ? <button type="button" disabled={busy} onClick={() => void settle(item, "No date any more", { dueAt: null })} className="secondary-button">Someday</button>
                    : <button type="button" disabled={busy} onClick={() => void run(async () => { await post({ keep: item.id }); await load(true); })} className="secondary-button">Keep</button>}
                  <button type="button" disabled={busy} onClick={() => void settle(item, `Let go: ${item.title}`, { status: "cancelled" })} className="secondary-button">Let go</button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className={heading}>The week ahead</h2>
          <ul className="mt-3 divide-y divide-stone-200">
            {review.nextWeek.days.map((day) => {
              const events = review.nextWeek.events.filter((event) => (event.allDay ? event.startAt.slice(0, 10) : localDateKey(new Date(event.startAt))) === day.date);
              const due = review.nextWeek.due.filter((item) => item.dueAt && localDateKey(new Date(item.dueAt)) === day.date);
              return (
                <li key={day.date} className="grid gap-x-4 py-2.5 text-[15px] sm:grid-cols-[8rem_1fr]">
                  <span className="font-medium">{formatDay(day.date)}</span>
                  <span className="text-stone-700">
                    {events.map((event) => <span key={event.id} className="block">{event.allDay ? "" : `${new Date(event.startAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })} `}{event.title}</span>)}
                    {due.map((item) => <span key={item.id} className="block">Due: {item.title}</span>)}
                    {events.length + due.length === 0 ? <span className="text-stone-500">Open</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
          {review.inbox ? <p className="mt-3 text-[15px]"><Link href="/inbox" className="font-medium text-sky-800">{review.inbox} suggestion{review.inbox === 1 ? "" : "s"} waiting in the Inbox</Link></p> : null}
        </section>

        <section>
          <label><span className={heading}>Notes</span>
            <textarea rows={4} maxLength={10_000} value={notes} onChange={(event) => setNotes(event.target.value)} onBlur={() => void saveNotes()} placeholder="What went well, what to change" className="field mt-3 h-auto py-2.5" />
          </label>
          <div className="mt-4 flex items-center gap-4">
            {review.completedAt ? (
              <><p className="text-[15px] font-medium text-sky-800">Finished {formatMoment(review.completedAt)}</p><button type="button" className="secondary-button" disabled={busy} onClick={() => void run(async () => { await post({ complete: false }); await load(true); })}>Reopen</button></>
            ) : <button type="button" disabled={busy} className="primary-button h-11" onClick={() => void run(async () => { await post({ notes, complete: true }); savedNotes.current = notes; await load(true); toast("Review finished. Have a good week."); })}>Finish the review</button>}
          </div>
        </section>
      </div>
    </div>
  );
}
