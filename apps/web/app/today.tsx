"use client";

import { Mic, Plus, Star } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { api, errorText, formatDay, localDateKey, localTimezone, openCapture, openEditor, refreshLists } from "./client";
import { DayLoad } from "./day-load";
import { InboxPreview } from "./inbox/inbox-panel";
import { PeopleSoon } from "./people/people-soon";
import { SchedulePanel } from "./schedule-panel";
import { doneOn, dueKey, setStar, type Task } from "./task-data";
import { TaskRow } from "./task-row";
import { ErrorLine, PageHeader } from "./ui";

type ItemsPage = { date: string; items: Task[]; hasMore?: boolean; nextOffset?: number };
type Plan = { plan: { suggestedItemIds: string[] }; dueItems: Array<{ id: string }> };

async function loadTasks(): Promise<{ today: string; tasks: Task[] }> {
  const params = new URLSearchParams({ status: "open,active,waiting", includeDoneToday: "true", includeHidden: "true", timezone: localTimezone(), limit: "100" });
  let page = await api<ItemsPage>(`/v1/items?${params}`);
  const { date } = page;
  const tasks = new Map(page.items.map((item) => [item.id, item]));
  while (page.hasMore && page.nextOffset !== undefined) {
    params.set("offset", String(page.nextOffset));
    page = await api<ItemsPage>(`/v1/items?${params}`);
    for (const item of page.items) tasks.set(item.id, item);
  }
  return { today: date, tasks: [...tasks.values()] };
}

function QuickAdd() {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api("/v1/mobile/items", "POST", { title: title.trim(), timezone: localTimezone() });
      setTitle("");
      refreshLists();
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }
  return (
    <div className="mb-3">
      <form onSubmit={(event) => void submit(event)} className="flex gap-2">
        <input value={title} onChange={(event) => setTitle(event.target.value)} aria-label="New task" placeholder="Add a task" className="field mt-0 h-11 flex-1" />
        <button disabled={!title.trim() || busy} className="primary-button h-11"><Plus className="h-4 w-4" aria-hidden="true" />Add</button>
        <button type="button" onClick={() => openEditor(title.trim() ? { title: title.trim() } : {})} className="secondary-button h-11">With details</button>
        <button type="button" onClick={openCapture} aria-label="Speak a list" title="Speak a list" className="secondary-button h-11"><Mic className="h-4 w-4" aria-hidden="true" /></button>
      </form>
      {error ? <p role="alert" className="mt-1.5 text-sm text-rose-700">{error}</p> : null}
    </div>
  );
}

export function Today() {
  const params = useSearchParams();
  const areaId = params.get("area");
  const projectId = params.get("project");
  const [data, setData] = useState<{ today: string; tasks: Task[] }>();
  const [plan, setPlan] = useState<Plan>();
  const [error, setError] = useState<string>();
  const [groupBy, setGroupBy] = useState("area");

  const load = useCallback(async () => {
    try {
      const [tasks, nextPlan] = await Promise.all([
        loadTasks(), api<Plan>(`/v1/daily-plan?timezone=${encodeURIComponent(localTimezone())}`)
      ]);
      setData(tasks);
      setPlan(nextPlan);
      setError(undefined);
    } catch (caught) { setError(errorText(caught)); }
  }, []);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    const whenVisible = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("ryanos-items-refresh", refresh);
    document.addEventListener("visibilitychange", whenVisible);
    const timer = window.setInterval(whenVisible, 30_000);
    return () => {
      window.removeEventListener("ryanos-items-refresh", refresh);
      document.removeEventListener("visibilitychange", whenVisible);
      window.clearInterval(timer);
    };
  }, [load]);

  const today = data?.today ?? localDateKey();
  const tasks = data?.tasks ?? [];
  const scoped = areaId !== null || projectId !== null;
  const view = useMemo(() => {
    const inScope = (data?.tasks ?? []).filter((task) => !scoped ||
      (projectId ? task.scope?.project?.id === projectId : areaId === "unassigned" ? !task.scope?.area : task.scope?.area?.id === areaId));
    const isResting = (task: Task) => task.hiddenUntil !== undefined && !task.starred;
    const resting = inScope.filter(isResting).sort((a, b) => (dueKey(a) ?? "").localeCompare(dueKey(b) ?? ""));
    const awake = inScope.filter((task) => !isResting(task));
    const isLater = (task: Task) => task.blockedBy !== undefined && !task.starred;
    const later = awake.filter(isLater);
    const isWaiting = (task: Task) => task.status === "waiting" && !task.starred && !isLater(task);
    const waiting = awake.filter(isWaiting).sort((a, b) => (a.extras?.followUpOn ?? "9").localeCompare(b.extras?.followUpOn ?? "9"));
    const all = awake.filter((task) => !isLater(task));
    const ready = all.filter((task) => !isWaiting(task));
    if (scoped) return { focus: [], due: [], suggestions: [], rest: ready, resting, later, waiting };
    const byId = new Map(all.map((task) => [task.id, task]));
    const focus = all.filter((task) => task.starred);
    const due = (plan?.dueItems ?? []).flatMap(({ id }) => byId.get(id) ?? []).filter((task) => !task.starred);
    const shown = new Set([...focus, ...due].map((task) => task.id));
    const suggestions = [
      ...(plan?.plan.suggestedItemIds ?? []).flatMap((id) => byId.get(id) ?? []),
      ...[...ready].sort((a, b) => b.priorityScore - a.priorityScore)
    ].filter((task, index, list) => list.indexOf(task) === index && !shown.has(task.id) && task.status !== "waiting" && !doneOn(task, data!.today)).slice(0, 5);
    return { focus, due, suggestions, rest: ready.filter((task) => !shown.has(task.id)), resting, later, waiting: waiting.filter((task) => !shown.has(task.id)) };
  }, [data, plan, scoped, areaId, projectId]);

  const groups = useMemo(() => {
    const result = new Map<string, Task[]>();
    for (const task of view.rest) {
      const name = groupBy === "none" || scoped ? "" : groupBy === "project" ? task.scope?.project?.name ?? "No project" : task.scope?.area?.name ?? "No area";
      result.set(name, [...(result.get(name) ?? []), task]);
    }
    return [...result].sort(([a], [b]) => Number(a.startsWith("No ")) - Number(b.startsWith("No ")) || a.localeCompare(b));
  }, [view, groupBy, scoped]);

  const scopeName = projectId
    ? tasks.find((task) => task.scope?.project?.id === projectId)?.scope?.project?.name ?? "Project"
    : areaId === "unassigned" ? "No area" : tasks.find((task) => task.scope?.area?.id === areaId)?.scope?.area?.name ?? "Area";
  const list = (items: Task[], showArea = true) => (
    <ul className="divide-y divide-stone-200">{items.map((task) => <TaskRow key={task.id} task={task} today={today} showArea={showArea} />)}</ul>
  );
  const left = [...view.focus, ...view.due].filter((task) => !doneOn(task, today)).length;

  return (
    <>
      <PageHeader
        title={scoped ? scopeName : formatDay(today, { weekday: "long", month: "long", day: "numeric" })}
        detail={!data ? " " : scoped ? `${view.rest.filter((task) => !doneOn(task, today)).length} open` : left === 0 ? "Nothing left for today." : `${left} left for today`}
      />
      <ErrorLine error={error} />
      <div className={scoped ? "" : "grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_20rem]"}>
        <div className="min-w-0 space-y-8">
          {scoped ? null : (
            <section aria-labelledby="focus-heading">
              <h2 id="focus-heading" className="text-xl font-bold tracking-tight">Focus</h2>
              {view.focus.length > 0 ? list(view.focus) : data ? <p className="mt-2 text-[15px] text-stone-600">Star up to three things that would make today a good day.</p> : null}
              {data && view.suggestions.length > 0 ? (
                <details className="mt-2" open={view.focus.length === 0}>
                  <summary className="text-sm font-medium text-sky-800">Suggestions</summary>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {view.suggestions.map((task) => (
                      <li key={task.id}>
                        <button type="button" aria-label={`Add ${task.title} to focus`} onClick={() => void setStar(task, true).catch((caught) => setError(errorText(caught)))} className="secondary-button h-auto min-h-9 py-1.5 text-left">
                          <Star className="h-4 w-4 shrink-0 text-stone-500" aria-hidden="true" />{task.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </section>
          )}
          {view.due.length > 0 ? (
            <section aria-labelledby="due-heading"><h2 id="due-heading" className="text-xl font-bold tracking-tight">Due today</h2>{list(view.due)}</section>
          ) : null}
          <section aria-labelledby="open-heading">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 id="open-heading" className="text-xl font-bold tracking-tight">{scoped ? "Tasks" : "Everything else"}</h2>
              {scoped ? null : (
                <label className="flex items-center gap-2 whitespace-nowrap text-sm text-stone-600">Group by
                  <select value={groupBy} onChange={(event) => setGroupBy(event.target.value)} className="field mt-0 h-9 w-auto py-0">
                    <option value="area">Area</option><option value="project">Project</option><option value="none">Nothing</option>
                  </select>
                </label>
              )}
            </div>
            <QuickAdd />
            {!data && !error ? <p className="text-[15px] text-stone-600">Loading your tasks…</p> : null}
            {data && view.rest.length === 0 ? <p className="text-[15px] text-stone-600">Nothing here yet.</p> : null}
            {groups.map(([name, items]) => (
              <section key={name || "all"} className="mt-4">
                {name ? <h3 className="border-b border-stone-300 pb-1.5 text-[15px] font-semibold text-stone-700">{name} <span className="font-normal text-stone-500">{items.length}</span></h3> : null}
                {list(items, groupBy !== "area" && !scoped)}
              </section>
            ))}
          </section>
          {view.waiting.length > 0 ? (
            <section aria-labelledby="waiting-heading"><h2 id="waiting-heading" className="text-xl font-bold tracking-tight">Waiting on</h2>{list(view.waiting)}</section>
          ) : null}
          {view.later.length > 0 ? (
            <details>
              <summary className="text-xl font-bold tracking-tight">Comes later <span className="text-base font-normal text-stone-500">{view.later.length}</span></summary>
              {list(view.later)}
            </details>
          ) : null}
          {view.resting.length > 0 ? (
            <details>
              <summary className="text-xl font-bold tracking-tight">Repeating, not due yet <span className="text-base font-normal text-stone-500">{view.resting.length}</span></summary>
              {list(view.resting)}
            </details>
          ) : null}
        </div>
        {scoped ? null : <aside className="space-y-8"><DayLoad /><SchedulePanel /><PeopleSoon /><InboxPreview /></aside>}
      </div>
    </>
  );
}
