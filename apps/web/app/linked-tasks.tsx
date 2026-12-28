"use client";

import { formatDay, openEditor } from "./client";
import type { LinkedTask } from "./people/people-data";

const short = { month: "short", day: "numeric", year: "numeric" } as const;

/** Tasks tied to a person or a thing in the house. */
export function LinkedTasks({ tasks }: { tasks: LinkedTask[] }) {
  const open = tasks.filter((task) => task.status !== "done");
  return (
    <section>
      <h3 className="text-lg font-bold tracking-tight">Tasks</h3>
      {open.length === 0 ? <p className="mt-1 text-[15px] text-stone-600">None yet. Open a task and choose this under “Connected to”.</p> : null}
      <ul className="mt-1 divide-y divide-stone-200">
        {open.map((task) => (
          <li key={task.id} className="py-2.5">
            <button type="button" onClick={() => openEditor({ itemId: task.id })} className="text-left text-[15px] font-medium hover:underline">{task.title}</button>
            <p className="text-sm text-stone-600">{[task.dueOn ? `Due ${formatDay(task.dueOn, short)}` : undefined, task.doneOn[0] ? `last done ${formatDay(task.doneOn[0], short)}` : undefined].filter(Boolean).join(" · ")}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
