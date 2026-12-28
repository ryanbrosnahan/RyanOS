"use client";

import { ArrowLeft, ExternalLink, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, formatDay, localTimezone, refreshLists, toast } from "../client";
import { LinkedTasks } from "../linked-tasks";
import type { LinkedTask } from "../people/people-data";
import { restoreRecord } from "../task-data";
import { Dialog, ErrorLine, PageHeader } from "../ui";

type Work = { id: string; doneOn: string; what: string; who?: string; cost?: number };
type Thing = {
  id: string; name: string; room?: string; model?: string; serial?: string; boughtOn?: string; warrantyUntil?: string; notes?: string;
  parts: Array<{ name: string; size?: string }>; links: Array<{ label: string; url: string }>; work: Work[]; tasks: LinkedTask[];
};
type House = { today: string; things: Thing[] };
const full = { month: "short", day: "numeric", year: "numeric" } as const;
const money = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });

function ThingForm({ thing, onClose, onSaved }: { thing?: Thing | undefined; onClose: () => void; onSaved: (id: string) => void }) {
  const [parts, setParts] = useState(thing?.parts.length ? thing.parts : [{ name: "" }] as Thing["parts"]);
  const [links, setLinks] = useState(thing?.links.length ? thing.links : [{ label: "", url: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const text = (key: string) => String(values.get(key)).trim();
    setBusy(true);
    setError(undefined);
    try {
      const saved = await api<{ thing: { id: string } }>(thing ? `/v1/house/${thing.id}` : "/v1/house", thing ? "PATCH" : "POST", {
        name: text("name"), room: text("room"), model: text("model"), serial: text("serial"), notes: text("notes"),
        boughtOn: text("boughtOn") || null, warrantyUntil: text("warrantyUntil") || null,
        parts: parts.filter((part) => part.name.trim()), links: links.filter((link) => link.url.trim()).map((link) => ({ ...link, url: link.url.trim() }))
      });
      onSaved(saved.thing.id);
    } catch (caught) { setError(errorText(caught)); setBusy(false); }
  }
  const input = (name: "name" | "room" | "model" | "serial", label: string, placeholder?: string) => (
    <label className="block">{label}<input name={name} required={name === "name"} autoFocus={name === "name"} maxLength={200} placeholder={placeholder} defaultValue={thing?.[name]} className="field" /></label>
  );
  return (
    <Dialog title={thing ? `Edit ${thing.name}` : "Add to the house file"} onClose={onClose} wide>
      <ErrorLine error={error} />
      <form onSubmit={(event) => void save(event)} className="space-y-4 text-sm font-medium text-stone-700">
        <div className="grid gap-4 sm:grid-cols-2">
          {input("name", "Name", "Furnace")}{input("room", "Where it is", "Basement")}{input("model", "Model")}{input("serial", "Serial number")}
          <label className="block">Bought<input name="boughtOn" type="date" defaultValue={thing?.boughtOn} className="field" /></label>
          <label className="block">Warranty until<input name="warrantyUntil" type="date" defaultValue={thing?.warrantyUntil} className="field" /></label>
        </div>
        <fieldset><legend>Filters and parts</legend>
          {parts.map((part, index) => (
            <div key={index} className="mt-2 grid grid-cols-[1fr_1fr_auto] gap-2">
              <input aria-label={`Part ${index + 1}`} placeholder="Filter" maxLength={200} value={part.name} onChange={(event) => setParts(parts.map((entry, at) => at === index ? { ...entry, name: event.target.value } : entry))} className="field mt-0" />
              <input aria-label={`Size of part ${index + 1}`} placeholder="16x25x1" maxLength={200} value={part.size ?? ""} onChange={(event) => setParts(parts.map((entry, at) => at === index ? { ...entry, size: event.target.value } : entry))} className="field mt-0" />
              <button type="button" aria-label={`Remove part ${index + 1}`} onClick={() => setParts(parts.filter((_part, at) => at !== index))} className="icon-button h-10 border-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            </div>
          ))}
          <button type="button" onClick={() => setParts([...parts, { name: "" }])} className="mt-2 text-sky-800 hover:underline">Add another part</button>
        </fieldset>
        <fieldset><legend>Links, such as the manual</legend>
          {links.map((link, index) => (
            <div key={index} className="mt-2 grid grid-cols-[1fr_2fr_auto] gap-2">
              <input aria-label={`Name of link ${index + 1}`} placeholder="Manual" maxLength={200} value={link.label} onChange={(event) => setLinks(links.map((entry, at) => at === index ? { ...entry, label: event.target.value } : entry))} className="field mt-0" />
              <input type="url" aria-label={`Address of link ${index + 1}`} placeholder="https://" maxLength={2000} value={link.url} onChange={(event) => setLinks(links.map((entry, at) => at === index ? { ...entry, url: event.target.value } : entry))} className="field mt-0" />
              <button type="button" aria-label={`Remove link ${index + 1}`} onClick={() => setLinks(links.filter((_link, at) => at !== index))} className="icon-button h-10 border-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            </div>
          ))}
          <button type="button" onClick={() => setLinks([...links, { label: "", url: "" }])} className="mt-2 text-sky-800 hover:underline">Add another link</button>
        </fieldset>
        <label className="block">Notes<textarea name="notes" rows={3} maxLength={10_000} defaultValue={thing?.notes} className="field h-auto py-2" /></label>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="secondary-button">Cancel</button><button disabled={busy} className="primary-button">Save</button></div>
      </form>
    </Dialog>
  );
}

function ThingDetail({ thing, today, reload, onEdit, onError }: { thing: Thing; today: string; reload: () => Promise<void>; onEdit: () => void; onError: (message: string | undefined) => void }) {
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    onError(undefined);
    try { await action(); await reload(); return true; } catch (caught) { onError(errorText(caught)); return false; } finally { setBusy(false); }
  }
  async function addWork(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const text = (key: string) => String(values.get(key)).trim();
    if (await run(() => api(`/v1/house/${thing.id}/work`, "POST", { what: text("what"), doneOn: text("doneOn"), who: text("who"), cost: text("cost") ? Number(text("cost")) : null }))) form.reset();
  }
  const undoable = (path: string, message: string, kind: string, id: string) => run(async () => {
    await api(path, "DELETE");
    toast(message, async () => { await restoreRecord(kind, id); await reload(); });
  });
  const buy = (part: Thing["parts"][number]) => run(async () => {
    const name = [thing.name, part.name.toLowerCase()].join(" ");
    await api("/v1/shopping/items", "POST", { name, ...(part.size ? { note: part.size } : {}) });
    refreshLists();
    toast(`Added to shopping: ${name}`);
  });
  const facts = ([["Where", thing.room], ["Model", thing.model], ["Serial number", thing.serial], ["Bought", thing.boughtOn && formatDay(thing.boughtOn, full)],
    ["Warranty", thing.warrantyUntil && `${thing.warrantyUntil < today ? "Ended" : "Until"} ${formatDay(thing.warrantyUntil, full)}`]] as const).filter(([, value]) => value);
  // Jobs written down by hand and finished tasks read as one history.
  const history = [
    ...thing.work.map((work) => ({ key: work.id, on: work.doneOn, title: work.what, detail: [work.who, work.cost === undefined ? undefined : money(work.cost)].filter(Boolean).join(" · "), work })),
    ...thing.tasks.flatMap((task) => task.doneOn.map((on) => ({ key: `${task.id}:${on}`, on, title: task.title, detail: "", work: undefined })))
  ].sort((a, b) => b.on.localeCompare(a.on));
  return (
    <article className="min-w-0 space-y-8">
      <header>
        <Link href="/house" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-sky-800 lg:hidden"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Everything</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-2xl font-bold tracking-tight">{thing.name}</h2>
          <div className="flex gap-2"><button type="button" onClick={onEdit} className="secondary-button">Edit</button><button type="button" disabled={busy} onClick={() => void undoable(`/v1/house/${thing.id}`, `Deleted: ${thing.name}`, "thing", thing.id)} className="secondary-button text-rose-700">Delete</button></div>
        </div>
        <dl className="mt-3 grid max-w-xl grid-cols-[8rem_minmax(0,1fr)] gap-y-1.5 text-[15px]">
          {facts.map(([name, value]) => <div key={name} className="contents"><dt className="text-stone-600">{name}</dt><dd className="break-words">{value}</dd></div>)}
        </dl>
        {thing.notes ? <p className="mt-3 max-w-prose whitespace-pre-line text-[15px]">{thing.notes}</p> : null}
        {thing.links.length ? <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1">{thing.links.map((link) => <li key={link.url}><a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[15px] font-medium text-sky-800 hover:underline">{link.label || new URL(link.url).hostname}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a></li>)}</ul> : null}
      </header>
      {thing.parts.length ? (
        <section><h3 className="text-lg font-bold tracking-tight">Filters and parts</h3>
          <ul className="mt-1 divide-y divide-stone-200">{thing.parts.map((part, index) => (
            <li key={index} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1 text-[15px] font-medium">{part.name} <span className="font-normal text-stone-600">{part.size}</span></span><button type="button" disabled={busy} onClick={() => void buy(part)} aria-label={`Add ${part.name} to shopping`} className="secondary-button">Add to shopping</button></li>
          ))}</ul>
        </section>
      ) : null}
      <LinkedTasks tasks={thing.tasks} />
      <section><h3 className="text-lg font-bold tracking-tight">Past work</h3>
        <form onSubmit={(event) => void addWork(event)} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_8rem_6rem_auto]">
          <input name="what" required maxLength={1000} aria-label="What was done" placeholder="What was done" className="field col-span-2 mt-0 sm:col-span-1" />
          <input name="doneOn" type="date" required max={today} defaultValue={today} aria-label="Day" className="field mt-0" />
          <input name="who" maxLength={200} aria-label="Who did it" placeholder="Who" className="field mt-0" />
          <input name="cost" type="number" min={0} step="0.01" inputMode="decimal" aria-label="Cost" placeholder="Cost" className="field mt-0" />
          <button disabled={busy} className="primary-button h-10">Add</button>
        </form>
        <ul className="mt-2 divide-y divide-stone-200">{history.map((entry) => (
          <li key={entry.key} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1"><span className="block text-sm text-stone-600">{formatDay(entry.on, full)}</span><span className="block break-words text-[15px]">{entry.title}{entry.detail ? <span className="text-sm text-stone-600"> · {entry.detail}</span> : null}</span></span>
            {entry.work ? <button type="button" disabled={busy} onClick={() => void undoable(`/v1/house/work/${entry.work!.id}`, `Deleted: ${entry.title}`, "work", entry.work!.id)} aria-label={`Delete ${entry.title}`} className="icon-button border-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></button> : null}</li>
        ))}</ul>
      </section>
    </article>
  );
}

export function HousePanel() {
  const router = useRouter();
  const id = useSearchParams().get("id");
  const [data, setData] = useState<House>();
  const [error, setError] = useState<string>();
  const [form, setForm] = useState<{ thing?: Thing }>();
  const reload = useCallback(async () => { try { setData(await api<House>(`/v1/house?timezone=${encodeURIComponent(localTimezone())}`)); } catch (caught) { setError(errorText(caught)); } }, []);
  useEffect(() => {
    void reload();
    const refresh = () => void reload();
    window.addEventListener("ryanos-items-refresh", refresh);
    return () => window.removeEventListener("ryanos-items-refresh", refresh);
  }, [reload]);
  const chosen = data?.things.find((thing) => thing.id === id);
  return (
    <>
      <PageHeader title="House file" detail="Appliances and fixtures, with their parts, warranties and past work."><button type="button" onClick={() => setForm({})} className="primary-button h-11"><Plus className="h-4 w-4" aria-hidden="true" />Add something</button></PageHeader>
      <ErrorLine error={error} />
      {data?.things.length === 0 ? <p className="text-[15px] text-stone-600">Nothing here yet. The furnace and its filter size are a good place to start.</p> : null}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <ul className={`divide-y divide-stone-200 ${chosen ? "hidden lg:block" : ""}`}>
          {data?.things.map((thing) => (
            <li key={thing.id}><Link href={`/house?id=${thing.id}`} aria-current={thing.id === id ? "true" : undefined} className={`block rounded-lg px-3 py-2.5 ${thing.id === id ? "bg-sky-100" : "hover:bg-stone-100"}`}>
              <span className="block text-[15.5px] font-medium text-stone-950">{thing.name}</span><span className="block text-sm text-stone-600">{[thing.room, thing.model].filter(Boolean).join(" · ") || "No details yet"}</span>
            </Link></li>
          ))}
        </ul>
        {chosen && data ? <ThingDetail key={chosen.id} thing={chosen} today={data.today} reload={reload} onEdit={() => setForm({ thing: chosen })} onError={setError} />
          : data?.things.length ? <p className="hidden text-[15px] text-stone-600 lg:block">Choose something to see its details.</p> : null}
      </div>
      {form ? <ThingForm thing={form.thing} onClose={() => setForm(undefined)} onSaved={(saved) => { setForm(undefined); void reload(); router.push(`/house?id=${saved}`); }} /> : null}
    </>
  );
}
