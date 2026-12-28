"use client";

import {
  BarChart3, CalendarCheck, Check, FileText, History, ListChecks, MessageSquarePlus, Pencil, Repeat, Star, Trash2
} from "lucide-react";
import { useState } from "react";
import { TaskAdherenceReport } from "./adherence-report";
import { ApiError, errorText, formatDay, localTimezone, openEditor, openLog, refreshLists } from "./client";
import { ItemProgressDetails, type ItemDetailIntent, type ItemDetailIntentKind } from "./item-progress-details";
import {
  deleteTask, doneOn, dueKey, eligibleKey, lastDoneKey, setRoutineDay, setStar, setTaskDone, showsDays, type RoutineDay, type Task
} from "./task-data";
import { Dialog, RowMenu } from "./ui";

const weekdayLetters: Record<string, string> = { Sun: "Su", Mon: "Mo", Tue: "Tu", Wed: "We", Thu: "Th", Fri: "Fr", Sat: "Sa" };

function dayTone(day: RoutineDay, aim: boolean, today: boolean): string {
  const ring = aim ? "ring-2 ring-amber-400 ring-offset-1 ring-offset-transparent" : today ? "ring-2 ring-sky-300 ring-offset-1 ring-offset-transparent" : "";
  const tone = {
    completed: "border-sky-700 bg-sky-700 text-white",
    missed: "border-rose-300 bg-rose-50 text-rose-800",
    skipped: "border-amber-300 bg-amber-50 text-amber-800",
    deferred: "border-amber-300 bg-amber-50 text-amber-800",
    uncompleted: "border-stone-300 bg-white text-stone-600 hover:bg-stone-100",
    none: "border-stone-300 bg-white text-stone-600 hover:bg-stone-100"
  }[day.status];
  return `${ring} ${tone}`;
}

function dueText(task: Task, today: string): { text: string; late: boolean } | undefined {
  const due = dueKey(task);
  if (!due) return undefined;
  if (due === today) return { text: "Today", late: false };
  if (due < today) return { text: `Since ${formatDay(due, { month: "short", day: "numeric" })}`, late: true };
  return { text: formatDay(due, { weekday: "short", month: "short", day: "numeric" }), late: false };
}

export function TaskRow({ task, today, showArea = true }: { task: Task; today: string; showArea?: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [early, setEarly] = useState<string>();
  const [pickingDay, setPickingDay] = useState(false);
  const [panel, setPanel] = useState<ItemDetailIntent | "report">();
  const done = doneOn(task, today);
  const recurrence = task.recurrence;
  const due = dueText(task, today);
  const aim = recurrence ? dueKey(task) : undefined;
  const eligible = eligibleKey(task);
  const lastDone = lastDoneKey(task);

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setError(undefined);
    try { await action(); } catch (caught) { setError(errorText(caught)); } finally { setPending(false); }
  }
  const markDay = (day: string, completed: boolean, allowEarly = false) => run(async () => {
    try {
      await setRoutineDay(task, day, completed, today, allowEarly);
      setEarly(undefined);
    } catch (caught) {
      // The server refuses a day inside the minimum gap until the person says it really happened.
      if (caught instanceof ApiError && caught.status === 409) setEarly(day);
      else throw caught;
    }
  });
  const toggleDone = () => recurrence ? markDay(today, !done) : run(() => setTaskDone(task, !done));
  const show = (kind: ItemDetailIntentKind) => setPanel((current) =>
    typeof current === "object" && current.kind === kind ? undefined : { kind, nonce: Date.now() });

  const facts = [
    showArea ? task.scope?.area?.name : undefined,
    task.scope?.project?.name,
    recurrence?.summary,
    task.blockedBy ? `after “${task.blockedBy.title}”` : undefined,
    task.spare?.text,
    recurrence?.remaining !== undefined && !task.spare ? `${recurrence.remaining} left` : undefined,
    recurrence && !recurrence.summary && lastDone ? `last done ${formatDay(lastDone, { month: "short", day: "numeric" })}` : undefined,
    task.checklist?.total ? `${task.checklist.completed} of ${task.checklist.total} steps` : undefined,
    task.progress?.count ? `${task.progress.count} note${task.progress.count === 1 ? "" : "s"}` : undefined,
    task.estimateMinutes ? `${task.estimateMinutes} min` : undefined
  ].filter(Boolean);

  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <button
          type="button" disabled={pending} onClick={() => void toggleDone()} aria-pressed={done}
          aria-label={done ? `Mark ${task.title} not done` : `Mark ${task.title} done${recurrence ? " today" : ""}`}
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 disabled:opacity-60 ${done ? "border-sky-700 bg-sky-700 text-white" : "border-stone-400 text-transparent hover:border-sky-700 hover:text-sky-700"}`}
        >
          <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <button type="button" onClick={() => openEditor({ itemId: task.id })} className={`min-w-0 break-words text-left text-[15.5px] font-medium hover:underline ${done ? "text-stone-500 line-through" : "text-stone-950"}`}>
              {task.title}
            </button>
            {task.status === "waiting" ? <span className="rounded-md bg-amber-50 px-1.5 text-sm text-amber-900">{task.extras?.waitingFor ? `Waiting on ${task.extras.waitingFor}` : "Waiting"}{task.extras?.followUpOn ? task.extras.followUpOn <= today ? ", time to ask again" : `, ask again ${formatDay(task.extras.followUpOn)}` : ""}</span> : null}
            {task.priority === "urgent" || task.priority === "high" ? <span className="rounded-md bg-rose-50 px-1.5 text-sm text-rose-800">{task.priority === "urgent" ? "Urgent" : "High priority"}</span> : null}
          </div>
          <p className="mt-0.5 text-sm text-stone-600">
            {due && !done ? <span className={`mr-2 sm:hidden ${due.late ? "font-medium text-amber-800" : "text-stone-900"}`}>{due.text}</span> : null}
            {facts.join(" · ")}
          </p>
        </div>
        {due && !done ? <span className={`mt-1 hidden shrink-0 text-sm sm:block ${due.late ? "font-medium text-amber-800" : "text-stone-600"}`}>{due.text}</span> : null}
        <button
          type="button" disabled={pending || (done && !task.starred)} onClick={() => void run(() => setStar(task, !task.starred))} aria-pressed={task.starred}
          aria-label={task.starred ? `Take ${task.title} out of focus` : `Add ${task.title} to focus`} title={task.starred ? "In focus" : "Add to focus"}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-stone-100 disabled:opacity-40 ${task.starred ? "text-amber-700" : "text-stone-400"}`}
        >
          <Star className={`h-[18px] w-[18px] ${task.starred ? "fill-current" : ""}`} aria-hidden="true" />
        </button>
        <RowMenu
          label={`More for ${task.title}`}
          actions={[
            { label: "Edit", icon: <Pencil className="h-4 w-4" />, onSelect: () => openEditor({ itemId: task.id }) },
            { label: recurrence ? "Change repeating" : "Make it repeat", icon: <Repeat className="h-4 w-4" />, onSelect: () => openEditor({ itemId: task.id, section: "repeat" }) },
            ...(recurrence ? [{ label: "Done on another day", icon: <CalendarCheck className="h-4 w-4" />, onSelect: () => setPickingDay(true) }] : []),
            { label: "Notes", icon: <MessageSquarePlus className="h-4 w-4" />, onSelect: () => show("note") },
            { label: "Checklist", icon: <ListChecks className="h-4 w-4" />, onSelect: () => show("checklist") },
            { label: "Summary", icon: <FileText className="h-4 w-4" />, onSelect: () => show("summary") },
            ...(recurrence ? [{ label: "Log and past checklists", icon: <History className="h-4 w-4" />, onSelect: () => openLog({ itemId: task.id, title: task.title }) }] : []),
            ...(recurrence ? [{ label: "History report", icon: <BarChart3 className="h-4 w-4" />, onSelect: () => setPanel("report") }] : []),
            { label: "Delete", icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => void run(() => deleteTask(task)) }
          ]}
        />
      </div>
      <div className="pl-10">
        {recurrence && showsDays(task) ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {recurrence.week.days.map((day) => {
            const complete = day.status === "completed";
            return (
              <button
                key={day.date} type="button" disabled={pending} onClick={() => void markDay(day.date, !complete)} aria-pressed={complete}
                aria-label={`${task.title}, ${formatDay(day.date)}${day.date === aim ? ", planned day" : ""}${complete ? ", done" : ""}`}
                title={formatDay(day.date)}
                className={`h-9 w-9 rounded-full border text-[13px] font-semibold disabled:opacity-60 ${dayTone(day, day.date === aim, day.date === today)}`}
              >
                {complete ? <Check className="mx-auto h-4 w-4" strokeWidth={3} aria-hidden="true" /> : weekdayLetters[day.weekday] ?? day.weekday.slice(0, 2)}
              </button>
            );
          })}
        </div>
      ) : null}
      {eligible && eligible > today ? <p className="mt-1.5 text-sm text-stone-600">Not before {formatDay(eligible)}{lastDone ? `, because it was last done ${formatDay(lastDone)}` : ""}.</p> : null}
      {error ? <p role="alert" className="mt-1.5 text-sm text-rose-700">{error}</p> : null}
      </div>
      {panel === "report" ? <div className="sm:pl-10"><TaskAdherenceReport itemId={task.id} timezone={localTimezone()} onClose={() => setPanel(undefined)} /></div> : null}
      {typeof panel === "object" ? (
        <div className="sm:pl-10">
          <ItemProgressDetails item={task} timezone={localTimezone()} intent={panel} onRequestClose={() => setPanel(undefined)} onChanged={refreshLists} />
        </div>
      ) : null}
      {early ? (
        <Dialog title="Sooner than the gap you set" onClose={() => setEarly(undefined)}>
          <p className="text-[15px] leading-6 text-stone-700">
            “{task.title}” should be at least {recurrence?.policy.minimumIntervalDays} days apart
            {lastDone ? `, and it was last done ${formatDay(lastDone)}` : ""}. Record it on {formatDay(early)} anyway?
            The next one will count from the latest date.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="secondary-button" onClick={() => setEarly(undefined)}>Don’t record it</button>
            <button type="button" className="primary-button" disabled={pending} onClick={() => void markDay(early, true, true)}>Yes, it was done then</button>
          </div>
        </Dialog>
      ) : null}
      {pickingDay ? (
        <Dialog title="Done on another day" onClose={() => setPickingDay(false)}>
          <form onSubmit={(event) => {
            event.preventDefault();
            const day = String(new FormData(event.currentTarget).get("day"));
            setPickingDay(false);
            void markDay(day, true);
          }}>
            <label className="block text-sm font-medium text-stone-700">Which day was “{task.title}” done?
              <input name="day" type="date" required max={today} defaultValue={today} className="field mt-1.5" />
            </label>
            <div className="mt-5 flex justify-end"><button className="primary-button">Save</button></div>
          </form>
        </Dialog>
      ) : null}
    </li>
  );
}
