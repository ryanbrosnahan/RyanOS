"use client";

import { Check, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { api, errorText, formatDay, refreshLists, toast } from "../client";
import { restoreRecord } from "../task-data";
import { Dialog, ErrorLine, RowMenu } from "../ui";

type ShoppingItem = {
  id: string; name: string; normalizedName: string; category: string; quantity?: string; note?: string; checked: boolean; staple: boolean;
};
type Suggestion = {
  id: string; name: string; normalizedName: string; category: string; lastPurchasedAt?: string; staple: boolean;
  cadence?: { everyDays: number; nextOn: string; due: boolean };
};
type ShoppingList = { categories: string[]; items: ShoppingItem[]; suggestions: Suggestion[] };

const label = (category: string) => category.slice(0, 1).toUpperCase() + category.slice(1);

function rhythm(suggestion: Suggestion): string {
  const { cadence, lastPurchasedAt } = suggestion;
  if (cadence) {
    const weeks = Math.round(cadence.everyDays / 7);
    const every = cadence.everyDays < 11 ? cadence.everyDays <= 1 ? "every day" : `every ${cadence.everyDays} days` : `every ${weeks} weeks`;
    return cadence.due ? `Usually ${every}, probably due` : `Usually ${every}, next around ${formatDay(cadence.nextOn, { month: "short", day: "numeric" })}`;
  }
  return lastPurchasedAt ? `Last bought ${formatDay(lastPurchasedAt, { month: "short", day: "numeric" })}` : "Not bought yet";
}

export function ShoppingListPanel() {
  const [data, setData] = useState<ShoppingList>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [editing, setEditing] = useState<ShoppingItem>();

  const load = useCallback(async () => {
    try { setData(await api<ShoppingList>("/v1/shopping/list")); setError(undefined); } catch (caught) { setError(errorText(caught)); }
  }, []);
  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("ryanos-items-refresh", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("ryanos-items-refresh", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);

  /** Every change answers with the whole list. */
  async function change(path: string, method: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setError(undefined);
    try {
      setData(await api<ShoppingList>(path, method, body));
      window.dispatchEvent(new Event("ryanos-counts-refresh"));
      return true;
    } catch (caught) { setError(errorText(caught)); return false; } finally { setBusy(false); }
  }
  async function check(item: ShoppingItem, checked: boolean) {
    if (await change(`/v1/shopping/items/${item.id}/check`, "POST", { checked }) && checked) toast(`Bought: ${item.name}`, () => check(item, false));
  }
  const setStaple = (target: ShoppingItem | Suggestion, staple: boolean) =>
    change("/v1/shopping/staples", "POST", { name: target.name, normalizedName: target.normalizedName, category: target.category, staple });
  async function remove(item: ShoppingItem) {
    if (await change(`/v1/shopping/items/${item.id}`, "PATCH", { deleted: true })) toast(`Removed: ${item.name}`, () => restoreRecord("shopping", item.id));
  }

  const groups = useMemo(() => {
    const result = new Map<string, ShoppingItem[]>();
    for (const item of [...(data?.items ?? [])].filter((entry) => !entry.checked).sort((a, b) => a.name.localeCompare(b.name))) {
      result.set(item.category, [...(result.get(item.category) ?? []), item]);
    }
    return [...result];
  }, [data]);
  const bought = data?.items.filter((item) => item.checked) ?? [];
  const categories = data?.categories ?? [];

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const name = String(values.get("name")).trim();
    if (!name) return;
    const quantity = String(values.get("quantity")).trim();
    const category = String(values.get("category"));
    if (await change("/v1/shopping/items", "POST", { name, ...(quantity ? { quantity } : {}), ...(category ? { category } : {}) })) {
      form.reset();
      form.querySelector("input")?.focus();
    }
  }
  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const values = new FormData(event.currentTarget);
    const text = (key: string) => String(values.get(key)).trim();
    if (!text("name")) return;
    if (await change(`/v1/shopping/items/${editing.id}`, "PATCH", {
      ...(text("name") !== editing.name ? { name: text("name") } : {}), category: text("category"), quantity: text("quantity") || null, note: text("note") || null
    })) setEditing(undefined);
  }

  const categoryOptions = categories.map((category) => <option key={category} value={category}>{label(category)}</option>);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0">
        <ErrorLine error={error} />
        <form onSubmit={(event) => void add(event)} className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_11rem_auto]">
          <input name="name" aria-label="Item" placeholder="Add an item" required className="field mt-0 col-span-2 h-11 sm:col-span-1" />
          <input name="quantity" aria-label="How much" placeholder="How much" className="field mt-0 h-11" />
          <select name="category" aria-label="Category" className="field mt-0 h-11"><option value="">Pick category for me</option>{categoryOptions}</select>
          <button disabled={busy} className="primary-button col-span-2 h-11 sm:col-span-1"><Plus className="h-4 w-4" aria-hidden="true" />Add</button>
        </form>
        {data && groups.length === 0 ? <p className="mt-6 text-[15px] text-stone-600">The list is empty.</p> : null}
        {groups.map(([category, items]) => (
          <section key={category} className="mt-6">
            <h2 className="border-b border-stone-300 pb-1.5 text-[15px] font-semibold text-stone-700">{label(category)}</h2>
            <ul className="divide-y divide-stone-200">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-2">
                  <button type="button" disabled={busy} onClick={() => void check(item, true)} aria-label={`Mark ${item.name} bought`} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-stone-400 text-transparent hover:border-sky-700 hover:text-sky-700"><Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" /></button>
                  <button type="button" onClick={() => setEditing(item)} className="min-w-0 flex-1 py-1 text-left hover:underline">
                    <span className="block break-words text-[15.5px] font-medium text-stone-950">{item.name}</span>
                    {item.quantity || item.note ? <span className="block text-sm text-stone-600">{[item.quantity, item.note].filter(Boolean).join(" · ")}</span> : null}
                  </button>
                  {item.staple ? <span className="text-sm text-stone-600">Staple</span> : null}
                  <RowMenu label={`More for ${item.name}`} actions={[
                    { label: "Edit", icon: <Pencil className="h-4 w-4" />, onSelect: () => setEditing(item) },
                    { label: item.staple ? "Not a staple" : "Make it a staple", icon: <Star className="h-4 w-4" />, onSelect: () => void setStaple(item, !item.staple) },
                    { label: "Remove", icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => void remove(item) }
                  ]} />
                </li>
              ))}
            </ul>
          </section>
        ))}
        {bought.length > 0 ? (
          <section className="mt-8">
            <h2 className="border-b border-stone-300 pb-1.5 text-[15px] font-semibold text-stone-700">Bought in the last day</h2>
            <ul className="divide-y divide-stone-200">
              {bought.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-2.5">
                  <button type="button" disabled={busy} onClick={() => void check(item, false)} aria-label={`Put ${item.name} back on the list`} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-700 text-white"><Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" /></button>
                  <span className="min-w-0 flex-1 truncate text-[15px] text-stone-600 line-through">{item.name}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      {data?.suggestions.length ? (
        <aside>
          <h2 className="text-xl font-bold tracking-tight">Buy again</h2>
          <ul className="mt-2 divide-y divide-stone-200">
            {data.suggestions.map((suggestion) => (
              <li key={suggestion.id} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[15px] font-medium text-stone-950">{suggestion.name}</span>
                  <span className={`block text-sm ${suggestion.cadence?.due ? "font-medium text-amber-800" : "text-stone-600"}`}>{rhythm(suggestion)}</span>
                </span>
                <button type="button" disabled={busy} onClick={() => void setStaple(suggestion, !suggestion.staple)} aria-pressed={suggestion.staple} aria-label={`${suggestion.name} is a staple`} title={suggestion.staple ? "A staple" : "Make it a staple"} className={`flex h-9 w-9 items-center justify-center rounded-lg hover:bg-stone-100 ${suggestion.staple ? "text-amber-700" : "text-stone-400"}`}><Star className={`h-4 w-4 ${suggestion.staple ? "fill-current" : ""}`} aria-hidden="true" /></button>
                <button type="button" disabled={busy} onClick={() => void change("/v1/shopping/items", "POST", { name: suggestion.name, category: suggestion.category })} aria-label={`Add ${suggestion.name} to the list`} className="secondary-button">Add</button>
              </li>
            ))}
          </ul>
        </aside>
      ) : null}

      {editing ? (
        <Dialog title="Edit item" onClose={() => setEditing(undefined)}>
          <ErrorLine error={error} />
          <form onSubmit={(event) => void saveEdit(event)} className="space-y-4 text-sm font-medium text-stone-700">
            <label className="block">Item<input name="name" required defaultValue={editing.name} className="field mt-1" /></label>
            <div className="grid grid-cols-2 gap-4">
              <label className="block">How much<input name="quantity" defaultValue={editing.quantity ?? ""} className="field mt-1" /></label>
              <label className="block">Category<select name="category" defaultValue={editing.category} className="field mt-1">{categoryOptions}</select></label>
            </div>
            <label className="block">Note<input name="note" defaultValue={editing.note ?? ""} className="field mt-1" /></label>
            <div className="flex items-center gap-2 pt-1">
              <button type="button" onClick={() => { const item = editing; setEditing(undefined); void remove(item); }} className="mr-auto min-h-9 text-rose-700">Remove</button>
              <button type="button" onClick={() => setEditing(undefined)} className="secondary-button">Cancel</button>
              <button disabled={busy} className="primary-button">Save</button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}
