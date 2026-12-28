"use client";

import { useEffect, useState } from "react";
import { api, localTimezone } from "./client";
import type { Task } from "./task-data";

export type ExtrasForm = {
  logFields: Array<"site" | "weight" | "feeling">; keepSteps: boolean; remindAt: string; waitingFor: string; followUpOn: string;
  afterItemId: string; personId: string; thingId: string;
};
export const blankExtras: ExtrasForm = { logFields: [], keepSteps: false, remindAt: "", waitingFor: "", followUpOn: "", afterItemId: "", personId: "", thingId: "" };
export const extrasOf = (task: Task): ExtrasForm => ({
  logFields: task.extras?.logFields ?? [], keepSteps: task.extras?.keepSteps ?? false, remindAt: task.extras?.remindAt ?? "",
  waitingFor: task.extras?.waitingFor ?? "", followUpOn: task.extras?.followUpOn ?? "", afterItemId: task.extras?.afterItemId ?? "",
  personId: task.extras?.personId ?? "", thingId: task.extras?.thingId ?? ""
});
/** Only what changed. An emptied box clears the setting. */
export function extrasChanges(form: ExtrasForm, was: ExtrasForm): Record<string, unknown> {
  return Object.fromEntries((Object.keys(form) as Array<keyof ExtrasForm>)
    .filter((key) => JSON.stringify(form[key]) !== JSON.stringify(was[key]))
    .map((key) => [key, form[key] === "" ? null : form[key]]));
}

type Named = { id: string; name: string };
type Tag = { id: string; label?: string; lastTappedAt?: string };
const label = "block text-sm font-medium text-stone-700";
const asks = [["site", "Where (for a shot)"], ["weight", "Weight"], ["feeling", "How I felt"]] as const;

export function TaskExtrasFields({ form, set, itemId, repeats }: {
  form: ExtrasForm; set: (patch: Partial<ExtrasForm>) => void; itemId?: string | undefined; repeats: boolean;
}) {
  const [people, setPeople] = useState<Named[]>([]);
  const [things, setThings] = useState<Named[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  useEffect(() => {
    const zone = encodeURIComponent(localTimezone());
    void api<{ people: Named[] }>(`/v1/people?timezone=${zone}`).then((result) => setPeople(result.people)).catch(() => undefined);
    void api<{ things: Named[] }>(`/v1/house?timezone=${zone}`).then((result) => setThings(result.things)).catch(() => undefined);
    void api<{ items: Task[] }>(`/v1/items?limit=100&includeHidden=true&status=open,active,waiting&timezone=${zone}`).then((result) => setTasks(result.items.filter((task) => !task.recurrence && task.id !== itemId))).catch(() => undefined);
    if (itemId) void api<{ tags: Tag[] }>(`/v1/items/${itemId}/tags`).then((result) => setTags(result.tags)).catch(() => undefined);
  }, [itemId]);
  const missing = (value: string, list: Array<{ id: string }>) => value && !list.some((entry) => entry.id === value);

  return (
    <div className="space-y-5">
      <datalist id="people-names">{people.map((person) => <option key={person.id} value={person.name} />)}</datalist>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Phone reminder at<input type="time" value={form.remindAt} onChange={(event) => set({ remindAt: event.target.value })} className="field" /></label>
        <label className={label}>Hide until this is done
          <select value={form.afterItemId} onChange={(event) => set({ afterItemId: event.target.value })} className="field">
            <option value="">Show it now</option>{missing(form.afterItemId, tasks) ? <option value={form.afterItemId}>A finished task</option> : null}
            {tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
          </select>
        </label>
        <label className={label}>Connected to a person
          <select value={form.personId} onChange={(event) => set({ personId: event.target.value })} className="field"><option value="">No one</option>{missing(form.personId, people) ? <option value={form.personId}>Someone deleted</option> : null}{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select>
        </label>
        <label className={label}>Connected to the house file
          <select value={form.thingId} onChange={(event) => set({ thingId: event.target.value })} className="field"><option value="">Nothing</option>{missing(form.thingId, things) ? <option value={form.thingId}>Something deleted</option> : null}{things.map((thing) => <option key={thing.id} value={thing.id}>{thing.name}</option>)}</select>
        </label>
      </div>
      {repeats ? (
        <>
          <fieldset>
            <legend className="text-sm font-medium text-stone-700">Each time it’s done, also ask for</legend>
            <div className="mt-1.5 flex flex-wrap gap-x-6 gap-y-1">
              {asks.map(([field, name]) => <label key={field} className="flex min-h-9 items-center gap-2.5 text-[15px]"><input type="checkbox" checked={form.logFields.includes(field)} onChange={(event) => set({ logFields: event.target.checked ? [...form.logFields, field] : form.logFields.filter((value) => value !== field) })} className="h-4 w-4 accent-sky-700" />{name}</label>)}
            </div>
            {form.logFields.length ? <p className="text-sm text-stone-600">The real time is saved too. This is your own record, not dosing advice.</p> : null}
          </fieldset>
          <label className="flex items-center gap-2.5 text-[15px]"><input type="checkbox" checked={!form.keepSteps} onChange={(event) => set({ keepSteps: !event.target.checked })} className="h-4 w-4 accent-sky-700" />Clear the checklist each time it’s done</label>
        </>
      ) : null}
      {tags.length ? (
        <div><p className="text-sm font-medium text-stone-700">Phone tags</p>
          <ul className="mt-1 divide-y divide-stone-200">{tags.map((tag) => (
            <li key={tag.id} className="flex items-center gap-3 py-1.5 text-[15px]"><span className="flex-1">{tag.label ?? "Tag"}</span><button type="button" onClick={() => void api(`/v1/tags/${tag.id}`, "DELETE").then(() => setTags((current) => current.filter((entry) => entry.id !== tag.id))).catch(() => undefined)} className="secondary-button">Turn off</button></li>
          ))}</ul>
        </div>
      ) : null}
    </div>
  );
}
