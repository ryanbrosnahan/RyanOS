"use client";

import { BookOpen, CalendarDays, House, Link2, Mic, ListTodo, MessageSquare, Plus, Search, ShoppingBasket, StickyNote, Users } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api, errorText, formatMoment, openCapture, openEditor, refreshLists, toast } from "./client";

type Hit = { kind: "task" | "note" | "shopping" | "word" | "event" | "shared" | "chat" | "person" | "thing"; id: string; title: string; detail?: string; status?: string; itemId?: string; at?: string };
type Row = { key: string; icon: typeof Search; title: string; detail?: string; run: () => void };

const kinds: Record<Hit["kind"], { icon: typeof Search; label: string }> = {
  task: { icon: ListTodo, label: "Task" },
  note: { icon: StickyNote, label: "Note" },
  shopping: { icon: ShoppingBasket, label: "Shopping" },
  word: { icon: BookOpen, label: "Word" },
  event: { icon: CalendarDays, label: "Calendar" },
  shared: { icon: Link2, label: "Shared link" },
  chat: { icon: MessageSquare, label: "Chat" },
  person: { icon: Users, label: "Person" },
  thing: { icon: House, label: "House file" }
};

function describe(hit: Hit): string {
  const when = hit.at && (hit.kind === "event" || hit.kind === "chat" || hit.status === "bought") ? formatMoment(hit.at) : undefined;
  const status = hit.status && !["open", "inbound", "outbound", "unreviewed", "saved"].includes(hit.status) ? hit.status : undefined;
  return [kinds[hit.kind].label, status, when, hit.detail].filter(Boolean).join(" · ");
}

export function CommandBox({ onClose, onAsk, onNavigate, onOpenTask }: {
  onClose: () => void; onAsk: (text: string) => void; onNavigate: (href: string) => void; onOpenTask: (itemId: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [text, setText] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string>();
  const query = text.trim();

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (query.length < 2) { setHits([]); return; }
    let current = true;
    const timer = window.setTimeout(() => {
      api<{ hits: Hit[] }>(`/v1/search?limit=12&q=${encodeURIComponent(query)}`)
        .then((result) => { if (current) { setHits(result.hits); setError(undefined); } })
        .catch((caught) => { if (current) setError(errorText(caught)); });
    }, 150);
    return () => { current = false; window.clearTimeout(timer); };
  }, [query]);
  useEffect(() => { setActive(0); }, [query]);

  const rows = useMemo(() => {
    const add = (label: string, call: () => Promise<unknown>) => async () => {
      onClose();
      try { await call(); toast(label); refreshLists(); } catch (caught) { toast(errorText(caught)); }
    };
    const actions: Row[] = query === "" ? [
      { key: "new", icon: Plus, title: "New task", detail: "With a date, an area or a repeating schedule", run: () => { onClose(); openEditor(); } },
      { key: "speak", icon: Mic, title: "Speak a list", detail: "Say several things at once, then check them", run: () => { onClose(); openCapture(); } }
    ] : [
      { key: "task", icon: Plus, title: `Add “${query}” as a task`, run: add("Task added", () => api("/v1/mobile/items", "POST", { title: query })) },
      { key: "details", icon: ListTodo, title: "Add as a task with details", detail: "Set a date or make it repeat", run: () => { onClose(); openEditor({ title: query }); } },
      { key: "shopping", icon: ShoppingBasket, title: "Add to shopping", run: add("Added to shopping", () => api("/v1/shopping/items", "POST", { name: query })) },
      { key: "word", icon: BookOpen, title: "Save as a word", run: add("Word saved", () => api("/v1/vocabulary/entries", "POST", { term: query })) },
      { key: "ask", icon: MessageSquare, title: "Ask RyanOS about it", run: () => onAsk(query) }
    ];
    // A staple bought ten times is still one thing to find; hits arrive newest first.
    const distinct = hits.filter((hit, index) => hit.kind !== "shopping" ||
      hits.findIndex((other) => other.kind === "shopping" && other.title.toLowerCase() === hit.title.toLowerCase()) === index);
    const found: Row[] = distinct.map((hit) => ({
      key: `${hit.kind}:${hit.id}`, icon: kinds[hit.kind].icon, title: hit.title, detail: describe(hit),
      run: () => {
        if (hit.kind === "task") onOpenTask(hit.id);
        else if (hit.kind === "note") onOpenTask(hit.itemId!);
        else if (hit.kind === "chat") onAsk("");
        else onNavigate({ shopping: "/shopping", word: `/vocabulary?q=${encodeURIComponent(hit.title)}`, event: "/calendar", shared: "/shared", person: `/people?id=${hit.id}`, thing: `/house?id=${hit.id}` }[hit.kind]);
      }
    }));
    return { found, actions, all: [...found, ...actions] };
  }, [hits, query, onAsk, onClose, onNavigate, onOpenTask]);

  const rowView = (row: Row) => {
    const index = rows.all.indexOf(row);
    return (
      <button
        key={row.key} id={`${listId}-${index}`} role="option" aria-selected={index === active} type="button" tabIndex={-1}
        onMouseMove={() => setActive(index)} onClick={row.run}
        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left ${index === active ? "bg-sky-100" : ""}`}
      >
        <row.icon className="h-[18px] w-[18px] shrink-0 text-sky-700" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium text-stone-950">{row.title}</span>
          {row.detail ? <span className="block truncate text-sm text-stone-600">{row.detail}</span> : null}
        </span>
      </button>
    );
  };

  return (
    <dialog
      ref={dialog} aria-label="Search, add or ask"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onMouseDown={(event) => { if (event.target === dialog.current) onClose(); }}
      className="mx-auto mb-auto mt-[8dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-xl border border-stone-300 bg-white p-0 text-stone-900 shadow-2xl"
    >
      <div className="flex items-center gap-3 border-b border-stone-200 px-4">
        <Search className="h-5 w-5 text-stone-500" aria-hidden="true" />
        <input
          autoFocus role="combobox" aria-expanded="true" aria-controls={listId} aria-activedescendant={`${listId}-${active}`} aria-label="Search, add or ask"
          value={text} onChange={(event) => setText(event.target.value)} placeholder="Search, add or ask anything"
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const next = (active + (event.key === "ArrowDown" ? 1 : -1) + rows.all.length) % rows.all.length;
              setActive(next);
              document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
            } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              rows.all[active]?.run();
            }
          }}
          className="h-14 min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-stone-500"
        />
        <button type="button" onClick={onClose} className="text-sm font-medium text-stone-600">Close</button>
      </div>
      <div id={listId} role="listbox" aria-label="Results" className="max-h-[62dvh] overflow-y-auto p-2">
        {error ? <p role="alert" className="px-3 py-2 text-sm text-rose-700">{error}</p> : null}
        {rows.found.length > 0 ? <p className="px-3 pb-1 pt-2 text-sm text-stone-600">Found in RyanOS</p> : null}
        {rows.found.map(rowView)}
        {query ? <p className="px-3 pb-1 pt-3 text-sm text-stone-600">Do something with it</p> : null}
        {rows.actions.map(rowView)}
      </div>
    </dialog>
  );
}
