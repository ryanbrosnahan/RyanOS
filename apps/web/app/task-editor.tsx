"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorText, localDateKey, localTimezone, refreshLists, toast, type EditorRequest } from "./client";
import { newRule, RepeatEditor, type RuleDraft } from "./repeat-editor";
import { deleteTask, type Task } from "./task-data";
import { blankExtras, extrasChanges, extrasOf, TaskExtrasFields, type ExtrasForm } from "./task-extras-fields";
import { Dialog, ErrorLine } from "./ui";

type Scope = { id: string; name: string; areaId?: string };
type Form = { title: string; body: string; dueAt: string; areaId: string; projectId: string; priority: string; status: string; minutes: string };
const blank: Form = { title: "", body: "", dueAt: "", areaId: "", projectId: "", priority: "normal", status: "open", minutes: "" };

function toForm(task: Task): Form {
  return {
    title: task.title, body: task.body ?? "", dueAt: task.dueAt ? localDateKey(new Date(task.dueAt)) : "",
    areaId: task.scope?.area?.id ?? "", projectId: task.scope?.project?.id ?? "", priority: task.priority,
    status: task.status === "waiting" ? "waiting" : "open", minutes: task.estimateMinutes ? String(task.estimateMinutes) : ""
  };
}

export function TaskEditor({ request, areas, projects, onClose }: { request: EditorRequest; areas: Scope[]; projects: Scope[]; onClose: () => void }) {
  const [form, setForm] = useState<Form>({ ...blank, title: request.title ?? "" });
  const [original, setOriginal] = useState<{ form: Form; rule: RuleDraft | undefined }>({ form: blank, rule: undefined });
  const [task, setTask] = useState<Task>();
  const [extras, setExtras] = useState<ExtrasForm>(blankExtras);
  const [rule, setRule] = useState<RuleDraft>();
  const [converted, setConverted] = useState(false);
  const [ruleValid, setRuleValid] = useState(true);
  const [loading, setLoading] = useState(request.itemId !== undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // Remembered so that trying again after a partial failure edits the new task instead of adding a second one.
  const created = useRef<string | undefined>(undefined);
  const repeatRef = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));

  useEffect(() => {
    if (!request.itemId) return;
    const zone = encodeURIComponent(localTimezone());
    Promise.all([
      api<{ item: Task }>(`/v1/items/${request.itemId}/details?timezone=${zone}`),
      api<{ repeats: boolean; converted?: boolean; rule?: RuleDraft }>(`/v1/items/${request.itemId}/schedule?timezone=${zone}`)
    ]).then(([details, schedule]) => {
      const loaded = toForm(details.item);
      setTask(details.item);
      setForm(loaded);
      setExtras(extrasOf(details.item));
      setOriginal({ form: loaded, rule: schedule.rule });
      setRule(schedule.rule ?? (request.section === "repeat" ? newRule() : undefined));
      setConverted(schedule.converted === true);
    }).catch((caught) => setError(errorText(caught))).finally(() => setLoading(false));
  }, [request]);
  useEffect(() => {
    if (!loading && request.section === "repeat") repeatRef.current?.scrollIntoView({ block: "start" });
  }, [loading, request.section]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    const timezone = localTimezone();
    try {
      let id = request.itemId ?? created.current;
      if (!id) {
        const result = await api<{ item?: { id: string } }>("/v1/mobile/items", "POST", { title: form.title.trim(), timezone });
        id = result.item?.id;
        if (!id) throw new Error("The task was added but could not be opened. You can find it on Today.");
        created.current = id;
      }
      const was = original.form;
      const changes = {
        ...(form.title.trim() !== was.title ? { title: form.title.trim() } : {}),
        ...(form.body !== was.body ? { body: form.body } : {}),
        ...(form.dueAt !== was.dueAt ? { dueAt: form.dueAt ? new Date(`${form.dueAt}T12:00:00`).toISOString() : null } : {}),
        ...(form.areaId !== was.areaId ? { areaId: form.areaId || null } : {}),
        ...(form.projectId !== was.projectId ? { projectId: form.projectId || null } : {}),
        ...(form.priority !== was.priority ? { priority: form.priority } : {}),
        ...(form.status !== was.status ? { status: form.status } : {}),
        ...(form.minutes !== was.minutes && Number(form.minutes) > 0 ? { estimateMinutes: Number(form.minutes) } : {})
      };
      if (Object.keys(changes).length > 0) await api(`/v1/items/${id}`, "PATCH", { ...changes, timezone });
      if (rule && JSON.stringify(rule) !== JSON.stringify(original.rule)) await api(`/v1/items/${id}/schedule`, "PUT", { rule, timezone });
      else if (!rule && original.rule) await api(`/v1/items/${id}/schedule?timezone=${encodeURIComponent(timezone)}`, "DELETE", {});
      // Someone who is no longer waiting has no one to chase.
      const wanted = form.status === "waiting" ? extras : { ...extras, waitingFor: "", followUpOn: "" };
      const changed = extrasChanges(wanted, task ? extrasOf(task) : blankExtras);
      if (Object.keys(changed).length > 0) await api(`/v1/items/${id}/extras`, "PUT", { ...changed, timezone });
      toast(request.itemId ? "Saved" : "Task added");
      refreshLists();
      onClose();
    } catch (caught) {
      setError(errorText(caught));
      if (created.current) refreshLists();
    } finally { setBusy(false); }
  }

  const label = "block text-sm font-medium text-stone-700";
  const choices = projects.filter((project) => !form.areaId || !project.areaId || project.areaId === form.areaId);
  return (
    <Dialog title={request.itemId ? "Edit task" : "New task"} onClose={onClose} wide>
      <ErrorLine error={error} />
      {loading ? <p className="text-[15px] text-stone-600">Loading…</p> : request.itemId && !task ? null : (
        <form onSubmit={(event) => void save(event)} className="space-y-5">
          <label className={label}>Title<input required maxLength={500} autoFocus={request.section !== "repeat"} value={form.title} onChange={(event) => set({ title: event.target.value })} className="field mt-1" /></label>
          <label className={label}>Summary<textarea rows={3} maxLength={20_000} value={form.body} onChange={(event) => set({ body: event.target.value })} className="field mt-1 h-auto py-2" /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={label}>Area
              <select value={form.areaId} className="field mt-1" onChange={(event) => {
                const areaId = event.target.value;
                const project = projects.find((candidate) => candidate.id === form.projectId);
                set({ areaId, ...(project?.areaId && project.areaId !== areaId ? { projectId: "" } : {}) });
              }}><option value="">No area</option>{areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}</select>
            </label>
            <label className={label}>Project
              <select value={form.projectId} className="field mt-1" onChange={(event) => {
                const project = projects.find((candidate) => candidate.id === event.target.value);
                set({ projectId: event.target.value, ...(project?.areaId ? { areaId: project.areaId } : {}) });
              }}><option value="">No project</option>{choices.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
            </label>
            {rule ? null : <label className={label}>Due<input type="date" value={form.dueAt} onChange={(event) => set({ dueAt: event.target.value })} className="field mt-1" /></label>}
            <label className={label}>Priority
              <select value={form.priority} onChange={(event) => set({ priority: event.target.value })} className="field mt-1"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select>
            </label>
            <label className={label}>State
              <select value={form.status} onChange={(event) => set({ status: event.target.value })} className="field mt-1"><option value="open">Ready to do</option><option value="waiting">Waiting on someone</option></select>
            </label>
            {form.status === "waiting" ? <>
              <label className={label}>Waiting on<input list="people-names" maxLength={200} placeholder="Name" value={extras.waitingFor} onChange={(event) => setExtras({ ...extras, waitingFor: event.target.value })} className="field mt-1" /></label>
              <label className={label}>Ask again on<input type="date" value={extras.followUpOn} onChange={(event) => setExtras({ ...extras, followUpOn: event.target.value })} className="field mt-1" /></label>
            </> : null}
            <label className={label}>Minutes it takes<input type="number" min={1} max={100_000} required={original.form.minutes !== ""} value={form.minutes} onChange={(event) => set({ minutes: event.target.value })} className="field mt-1" /></label>
          </div>

          <div ref={repeatRef} className="border-t border-stone-200 pt-5">
            <label className="flex items-center gap-2.5 text-base font-semibold text-stone-950">
              <input type="checkbox" checked={rule !== undefined} onChange={(event) => setRule(event.target.checked ? original.rule ?? newRule() : undefined)} className="h-4 w-4 accent-sky-700" />Repeats
            </label>
            {converted && rule ? <p className="mt-2 text-sm text-stone-600">This schedule was set up in chat. These are the closest settings, and nothing changes unless you edit them.</p> : null}
            {rule ? <div className="mt-4"><RepeatEditor rule={rule} onChange={setRule} onWeeklyDose={() => setExtras((current) => ({ ...current, logFields: ["site", "weight", "feeling"] }))} itemId={request.itemId} onValid={setRuleValid} /></div> : null}
            {!rule && original.rule ? <p className="mt-2 text-sm text-stone-600">It will stop repeating. The history of when it was done is kept.</p> : null}
          </div>

          <div className="border-t border-stone-200 pt-5">
            <h3 className="mb-3 text-base font-semibold text-stone-950">More</h3>
            <TaskExtrasFields form={extras} set={(patch) => setExtras((current) => ({ ...current, ...patch }))} itemId={request.itemId} repeats={rule !== undefined} />
          </div>

          <div className="sticky bottom-0 -mx-5 -mb-5 flex items-center gap-2 border-t border-stone-200 bg-white px-5 py-3">
            {task ? <button type="button" className="mr-auto min-h-9 text-sm font-medium text-rose-700" onClick={() => { void deleteTask(task).then(onClose, (caught) => setError(errorText(caught))); }}>Delete</button> : <span className="mr-auto" />}
            <button type="button" onClick={onClose} className="secondary-button">Cancel</button>
            <button disabled={busy || !form.title.trim() || (rule !== undefined && !ruleValid)} className="primary-button">{busy ? "Saving…" : request.itemId ? "Save" : "Add task"}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
