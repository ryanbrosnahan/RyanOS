"use client";

import { ArrowLeft, Check, Gift, Phone, Plus, StickyNote, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, formatDay, localDateKey, localTimezone, refreshLists, toast } from "../client";
import { LinkedTasks } from "../linked-tasks";
import { restoreRecord } from "../task-data";
import { Dialog, ErrorLine, PageHeader } from "../ui";
import { birthdayText, lastSeenText, loadPeople, type PeopleList, type Person, type PersonEntry } from "./people-data";

const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const rhythms = [[7, "Every week"], [14, "Every 2 weeks"], [30, "Every month"], [90, "Every 3 months"], [180, "Twice a year"], [365, "Once a year"]] as const;
const full = { month: "short", day: "numeric", year: "numeric" } as const;

function PersonForm({ person, onClose, onSaved }: { person?: Person | undefined; onClose: () => void; onSaved: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const text = (key: string) => String(values.get(key)).trim();
    const number = (key: string) => text(key) ? Number(text(key)) : null;
    setBusy(true);
    setError(undefined);
    try {
      const saved = await api<{ person: { id: string } }>(person ? `/v1/people/${person.id}` : "/v1/people", person ? "PATCH" : "POST", {
        name: text("name"), relation: text("relation"), contact: text("contact"), notes: text("notes"),
        birthMonth: number("birthMonth"), birthDay: number("birthDay"), birthYear: number("birthYear"), keepInTouchDays: number("keepInTouchDays")
      });
      onSaved(saved.person.id);
    } catch (caught) { setError(errorText(caught)); setBusy(false); }
  }
  const known = rhythms.some(([days]) => days === person?.keepInTouchDays);
  return (
    <Dialog title={person ? `Edit ${person.name}` : "Add a person"} onClose={onClose}>
      <ErrorLine error={error} />
      <form onSubmit={(event) => void save(event)} className="space-y-4 text-sm font-medium text-stone-700">
        <label className="block">Name<input name="name" required maxLength={200} autoFocus defaultValue={person?.name} className="field" /></label>
        <div className="grid grid-cols-2 gap-4">
          <label className="block">Who they are<input name="relation" maxLength={200} placeholder="Sister, neighbor" defaultValue={person?.relation} className="field" /></label>
          <label className="block">Phone or email<input name="contact" maxLength={300} defaultValue={person?.contact} className="field" /></label>
        </div>
        <fieldset>
          <legend>Birthday</legend>
          <div className="mt-1 grid grid-cols-[1fr_5rem_6rem] gap-2">
            <select name="birthMonth" aria-label="Birth month" defaultValue={person?.birthMonth ?? ""} className="field mt-0"><option value="">Month</option>{months.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}</select>
            <input name="birthDay" type="number" min={1} max={31} aria-label="Birth day" placeholder="Day" defaultValue={person?.birthDay} className="field mt-0" />
            <input name="birthYear" type="number" min={1850} max={2200} aria-label="Birth year, if you know it" placeholder="Year" defaultValue={person?.birthYear} className="field mt-0" />
          </div>
        </fieldset>
        <label className="block">Remind me to say hello
          <select name="keepInTouchDays" defaultValue={person?.keepInTouchDays ?? ""} className="field">
            <option value="">No reminder</option>{rhythms.map(([days, name]) => <option key={days} value={days}>{name}</option>)}
            {person?.keepInTouchDays && !known ? <option value={person.keepInTouchDays}>Every {person.keepInTouchDays} days</option> : null}
          </select>
        </label>
        <label className="block">Notes<textarea name="notes" rows={3} maxLength={10_000} defaultValue={person?.notes} className="field h-auto py-2" /></label>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="secondary-button">Cancel</button><button disabled={busy} className="primary-button">Save</button></div>
      </form>
    </Dialog>
  );
}

function PersonDetail({ person, today, reload, onEdit, onError }: { person: Person; today: string; reload: () => Promise<void>; onEdit: () => void; onError: (message: string | undefined) => void }) {
  const [kind, setKind] = useState<PersonEntry["kind"]>("contact");
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    onError(undefined);
    try { await action(); await reload(); refreshLists(); return true; } catch (caught) { onError(errorText(caught)); return false; } finally { setBusy(false); }
  }
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (await run(() => api(`/v1/people/${person.id}/entries`, "POST", { kind, body: String(values.get("body")), occurredOn: String(values.get("on") ?? localDateKey()), timezone: localTimezone() }))) form.reset();
  }
  const undoable = (path: string, message: string, restoreKind: string, id: string) => run(async () => {
    await api(path, "DELETE");
    toast(message, async () => { await restoreRecord(restoreKind, id); await reload(); });
  });
  const gifts = person.entries.filter((entry) => entry.kind === "gift");
  const others = person.entries.filter((entry) => entry.kind !== "gift");
  const remove = (entry: PersonEntry) => (
    <button type="button" disabled={busy} onClick={() => void undoable(`/v1/people/entries/${entry.id}`, "Deleted", "entry", entry.id)} aria-label={`Delete ${entry.body || "this entry"}`} className="icon-button border-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
  );
  const kinds = [["contact", "In touch", Phone], ["gift", "Gift idea", Gift], ["note", "Note", StickyNote]] as const;
  return (
    <article className="min-w-0 space-y-8">
      <header>
        <Link href="/people" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-sky-800 lg:hidden"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Everyone</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-2xl font-bold tracking-tight">{person.name}</h2>
          <div className="flex gap-2"><button type="button" onClick={onEdit} className="secondary-button">Edit</button><button type="button" disabled={busy} onClick={() => void undoable(`/v1/people/${person.id}`, `Deleted: ${person.name}`, "person", person.id)} className="secondary-button text-rose-700">Delete</button></div>
        </div>
        <p className="mt-1 text-[15px] text-stone-700">{[person.relation, person.contact].filter(Boolean).join(" · ")}</p>
        <p className="mt-1 text-[15px] text-stone-700">{person.lastContact ? `Last in touch ${lastSeenText(person.lastContact.on, today)}` : "No calls or visits recorded yet"}{person.birthday ? `. ${birthdayText(person.birthday)}` : ""}.</p>
        {person.notes ? <p className="mt-3 max-w-prose whitespace-pre-line text-[15px]">{person.notes}</p> : null}
      </header>
      <form onSubmit={(event) => void add(event)} className="space-y-2">
        <div role="group" aria-label="What to add" className="flex flex-wrap gap-2">
          {kinds.map(([value, name, Icon]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)} className={`flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm ${kind === value ? "border-sky-700 bg-sky-100 font-semibold" : "border-stone-300 hover:bg-stone-100"}`}><Icon className="h-4 w-4" aria-hidden="true" />{name}</button>)}
        </div>
        <div className="flex flex-wrap gap-2">
          <input name="body" required={kind !== "contact"} maxLength={5000} aria-label="Details" placeholder={kind === "contact" ? "Called about the trip (optional)" : kind === "gift" ? "What they would like" : "Something to remember"} className="field mt-0 h-11 min-w-48 flex-1" />
          {kind === "contact" ? <input name="on" type="date" required max={today} defaultValue={today} aria-label="Day" className="field mt-0 h-11 w-40" /> : null}
          <button disabled={busy} className="primary-button h-11">Save</button>
        </div>
      </form>
      {gifts.length ? (
        <section>
          <h3 className="text-lg font-bold tracking-tight">Gift ideas</h3>
          <ul className="mt-1 divide-y divide-stone-200">
            {gifts.map((gift) => (
              <li key={gift.id} className="flex items-center gap-3 py-2">
                <button type="button" disabled={busy} aria-pressed={gift.givenOn !== undefined} aria-label={gift.givenOn ? `${gift.body} was not given` : `Mark ${gift.body} given`} onClick={() => void run(() => api(`/v1/people/entries/${gift.id}`, "PATCH", { givenOn: gift.givenOn ? null : today }))} className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${gift.givenOn ? "border-sky-700 bg-sky-700 text-white" : "border-stone-400 text-transparent hover:border-sky-700 hover:text-sky-700"}`}><Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" /></button>
                <span className="min-w-0 flex-1 break-words text-[15px]">{gift.body}{gift.givenOn ? <span className="text-sm text-stone-600"> given {formatDay(gift.givenOn, full)}</span> : null}</span>{remove(gift)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {others.length ? (
        <section>
          <h3 className="text-lg font-bold tracking-tight">History</h3>
          <ul className="mt-1 divide-y divide-stone-200">
            {others.map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1"><span className="block text-sm text-stone-600">{formatDay(entry.occurredOn, full)}{entry.kind === "note" ? " · Note" : ""}</span><span className="block break-words text-[15px]">{entry.body || "In touch"}</span></span>{remove(entry)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <LinkedTasks tasks={person.tasks} />
    </article>
  );
}

export function PeoplePanel() {
  const router = useRouter();
  const id = useSearchParams().get("id");
  const [data, setData] = useState<PeopleList>();
  const [error, setError] = useState<string>();
  const [form, setForm] = useState<{ person?: Person }>();
  const reload = useCallback(async () => { try { setData(await loadPeople()); } catch (caught) { setError(errorText(caught)); } }, []);
  useEffect(() => {
    void reload();
    const refresh = () => void reload();
    window.addEventListener("ryanos-items-refresh", refresh);
    return () => window.removeEventListener("ryanos-items-refresh", refresh);
  }, [reload]);
  const chosen = data?.people.find((person) => person.id === id);
  return (
    <>
      <PageHeader title="People" detail="Birthdays, gift ideas and when you were last in touch."><button type="button" onClick={() => setForm({})} className="primary-button h-11"><Plus className="h-4 w-4" aria-hidden="true" />Add a person</button></PageHeader>
      <ErrorLine error={error} />
      {data?.people.length === 0 ? <p className="text-[15px] text-stone-600">No one here yet.</p> : null}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <ul className={`divide-y divide-stone-200 ${chosen ? "hidden lg:block" : ""}`}>
          {data?.people.map((person) => {
            const soon = person.birthday && person.birthday.inDays <= 30 ? birthdayText(person.birthday) : undefined;
            const hello = person.helloDueOn && person.helloDueOn <= data.today;
            return (
              <li key={person.id}>
                <Link href={`/people?id=${person.id}`} aria-current={person.id === id ? "true" : undefined} className={`block rounded-lg px-3 py-2.5 ${person.id === id ? "bg-sky-100" : "hover:bg-stone-100"}`}>
                  <span className="block text-[15.5px] font-medium text-stone-950">{person.name}</span>
                  <span className={`block text-sm ${soon || hello ? "font-medium text-amber-800" : "text-stone-600"}`}>{soon ?? (person.lastContact ? `Last in touch ${lastSeenText(person.lastContact.on, data.today)}` : person.relation ?? "Nothing recorded yet")}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        {chosen && data ? <PersonDetail key={chosen.id} person={chosen} today={data.today} reload={reload} onEdit={() => setForm({ person: chosen })} onError={setError} />
          : data?.people.length ? <p className="hidden text-[15px] text-stone-600 lg:block">Choose someone to see their details.</p> : null}
      </div>
      {form ? <PersonForm person={form.person} onClose={() => setForm(undefined)} onSaved={(saved) => { setForm(undefined); void reload(); router.push(`/people?id=${saved}`); }} /> : null}
    </>
  );
}
