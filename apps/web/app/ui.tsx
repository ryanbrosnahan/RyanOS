"use client";

import { MoreHorizontal, X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

export function PageHeader({ title, detail, children }: { title: string; detail?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-stone-950">{title}</h1>
        {detail ? <p className="mt-1 text-[15px] text-stone-600">{detail}</p> : null}
      </div>
      {children}
    </header>
  );
}

/** A modal built on the browser's own dialog, which handles focus, Escape and the page behind it. */
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onMouseDown={(event) => { if (event.target === ref.current) onClose(); }}
      className={`m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-xl border border-stone-300 bg-white p-0 text-stone-900 shadow-2xl ${wide ? "max-w-2xl" : "max-w-md"}`}
    >
      <div className="p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-xl font-bold tracking-tight">{title}</h2>
          <button type="button" onClick={onClose} className="icon-button border-0" aria-label="Close"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export type MenuAction = { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean };

/** One "…" menu per row. Closes on choice, Escape or a click elsewhere. */
export function RowMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const details = ref.current;
      if (!details?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        details.querySelector("summary")?.focus();
      } else if (details.contains(event.target as Node)) return;
      details.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return (
    <details ref={ref} className="relative shrink-0">
      <summary aria-label={label} title="More" className="flex h-9 w-9 list-none items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 [&::-webkit-details-marker]:hidden">
        <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-52 rounded-lg border border-stone-300 bg-white p-1 shadow-lg">
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            disabled={action.disabled}
            onClick={() => { if (ref.current) ref.current.open = false; action.onSelect(); }}
            className={`flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-stone-100 disabled:opacity-50 ${action.danger ? "text-rose-700" : "text-stone-800"}`}
          >
            {action.icon}
            {action.label}
          </button>
        ))}
      </div>
    </details>
  );
}

export function Notice({ tone = "plain", children }: { tone?: "plain" | "problem"; children: ReactNode }) {
  return (
    <p role={tone === "problem" ? "alert" : undefined} className={`rounded-lg px-3 py-2 text-sm ${tone === "problem" ? "bg-rose-50 text-rose-800" : "bg-stone-50 text-stone-600"}`}>
      {children}
    </p>
  );
}

export function ErrorLine({ error }: { error: string | null | undefined }) {
  return error ? <div className="mb-3"><Notice tone="problem">{error}</Notice></div> : null;
}
