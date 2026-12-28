"use client";

import { Clock3, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorText, formatDay, formatMoment, refreshLists, toast } from "../client";
import { MarkdownContent } from "../markdown-content";
import { Dialog, ErrorLine, RowMenu, type MenuAction } from "../ui";

type Proposal = {
  actionType?: string; confidence?: number; draftReplyText?: string; initialProgressNote?: string; checklistItems?: string[]; rationale?: string;
  senderAddress?: string; senderPreference?: { disposition: "never" | "likely" }; triage?: { outcome: "actionable" | "maybe" };
  descriptionMarkdown?: string; recommendedAction?: string; valueEstimate?: string; rating?: number; fit?: string;
  sourceLinks?: Array<{ label?: string; url: string }>; sourceUrls?: string[];
};
type Entry = {
  kind: "email" | "opportunity" | "shared"; id: string; title: string; detail?: string; from?: string; url?: string; dueAt?: string;
  priority?: string; createdAt: string; proposal?: Proposal; until?: string;
};
type Inbox = { entries: Entry[]; later: Entry[] };

const kindNames = { email: "Email", opportunity: "Opportunity", shared: "Shared link" };

function useInbox() {
  const [data, setData] = useState<Inbox>();
  const [error, setError] = useState<string>();
  const load = useCallback(async () => {
    try { setData(await api<Inbox>("/v1/inbox")); setError(undefined); } catch (caught) { setError(errorText(caught)); }
  }, []);
  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("ryanos-counts-refresh", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("ryanos-counts-refresh", refresh); };
  }, [load]);
  return { data, error, setError };
}

const snooze = (entry: Entry, until: string | null) => api(`/v1/inbox/${entry.kind}/${entry.id}/snooze`, "POST", { until });

async function decide(entry: Entry, accept: boolean): Promise<void> {
  if (entry.kind === "shared") await api(`/v1/shared/${entry.id}`, "PATCH", { review: accept ? "saved" : "dismissed" });
  else await api(`/v1/${entry.kind === "email" ? "email/proposals" : "opportunity-proposals"}/${entry.id}/${accept ? "accept" : "reject"}`, "POST", {});
  refreshLists();
  toast(accept ? entry.kind === "shared" ? "Kept as a reference" : "Added to your tasks" : "Dismissed");
}

/** 8 AM local, a number of days from today. */
function morningIn(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(8, 0, 0, 0);
  return date.toISOString();
}
const daysToMonday = () => ((8 - new Date().getDay()) % 7) || 7;

function meta(entry: Entry): string {
  return [
    kindNames[entry.kind], entry.from, entry.dueAt ? `due ${formatDay(entry.dueAt)}` : undefined,
    entry.priority === "high" || entry.priority === "urgent" ? `${entry.priority} priority` : undefined
  ].filter(Boolean).join(" · ");
}

function EntryRow({ entry, onError }: { entry: Entry; onError: (message?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const { proposal } = entry;
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    onError(undefined);
    try { await action(); refreshLists(); } catch (caught) { onError(errorText(caught)); } finally { setBusy(false); }
  }
  const later = (label: string, until: string): MenuAction => ({
    label, icon: <Clock3 className="h-4 w-4" />,
    onSelect: () => void run(async () => { await snooze(entry, until); toast(`Back on ${formatMoment(until)}`, () => run(() => snooze(entry, null))); })
  });
  const sender = (disposition: "likely" | "never" | null, rejectCurrent = false) =>
    run(() => api(`/v1/email/proposals/${entry.id}/sender-preference`, "PUT", { disposition, rejectCurrent }));
  const links = [...new Map([...(proposal?.sourceLinks ?? []), ...(proposal?.sourceUrls ?? []).map((url): { url: string; label?: string } => ({ url }))].map((link) => [link.url, link])).values()]
    .filter((link) => /^https?:\/\//.test(link.url));
  const facts = [
    proposal?.fit && proposal.fit !== "unknown" ? `${proposal.fit} fit` : undefined, proposal?.rating !== undefined ? `rated ${proposal.rating}/10` : undefined,
    proposal?.valueEstimate, proposal?.senderPreference?.disposition === "likely" ? "usually actionable sender" : undefined
  ].filter(Boolean).join(" · ");
  const more = proposal && (proposal.checklistItems?.length || proposal.draftReplyText || proposal.initialProgressNote || proposal.descriptionMarkdown || proposal.recommendedAction || links.length > 0);

  return (
    <li className="py-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-stone-600">{meta(entry)}</p>
          <h3 className="mt-0.5 break-words text-base font-semibold text-stone-950">{entry.title}</h3>
          {entry.detail && entry.detail !== entry.title ? <p className="ryanos-clamp-3 mt-1 whitespace-pre-line text-[15px] leading-6 text-stone-700">{entry.detail}</p> : null}
          {facts ? <p className="mt-1 text-sm text-stone-600">{facts}</p> : null}
          {more ? (
            <details className="mt-2">
              <summary className="text-sm font-medium text-sky-800">Details</summary>
              <div className="mt-2 space-y-3 text-[15px] leading-6 text-stone-700">
                {proposal.recommendedAction ? <p>Suggested next step: {proposal.recommendedAction}</p> : null}
                {proposal.initialProgressNote ? <p>{proposal.initialProgressNote}</p> : null}
                {proposal.checklistItems?.length ? <ul className="list-disc pl-5">{proposal.checklistItems.map((step) => <li key={step}>{step}</li>)}</ul> : null}
                {proposal.draftReplyText ? <p className="whitespace-pre-wrap rounded-lg bg-stone-100 px-3 py-2">{proposal.draftReplyText}</p> : null}
                {proposal.descriptionMarkdown ? <MarkdownContent value={proposal.descriptionMarkdown} /> : null}
                {links.map((link) => <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer" className="block break-words text-sky-800 hover:underline">{link.label ?? link.url}</a>)}
              </div>
            </details>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {entry.until ? (
              <><span className="text-sm text-stone-600">Back {formatMoment(entry.until)}</span><button type="button" disabled={busy} onClick={() => void run(() => snooze(entry, null))} className="secondary-button">Show it now</button></>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => void run(() => decide(entry, true))} className="primary-button">{entry.kind === "shared" ? "Keep" : "Add to tasks"}</button>
                <button type="button" disabled={busy} onClick={() => void run(() => decide(entry, false))} className="secondary-button">Dismiss</button>
                {entry.kind === "shared" ? <Link href="/shared" className="px-2 text-sm font-medium text-sky-800">Open in Shared</Link> : null}
                {entry.url && /^https?:\/\//.test(entry.url) ? <a href={entry.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-2 text-sm font-medium text-sky-800">{entry.kind === "email" ? "Open email" : "Open source"}<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></a> : null}
              </>
            )}
          </div>
        </div>
        {entry.until ? null : (
          <RowMenu label={`Not now, and more for ${entry.title}`} actions={[
            later("Tomorrow morning", morningIn(1)), later("Next Monday", morningIn(daysToMonday())), later("In a month", morningIn(30)),
            ...(entry.kind === "email" ? [
              proposal?.senderPreference
                ? { label: "Forget sender choice", onSelect: () => void sender(null) }
                : { label: "Sender is usually useful", onSelect: () => void sender("likely") },
              { label: "Never suggest this sender", danger: true, onSelect: () => setBlocking(true) }
            ] : [])
          ]} />
        )}
      </div>
      {blocking ? (
        <Dialog title="Never suggest this sender?" onClose={() => setBlocking(false)}>
          <p className="text-[15px] leading-6 text-stone-700">Mail from {proposal?.senderAddress ?? entry.from ?? "this sender"} won’t turn into suggestions any more, and this one is dismissed. The mail itself isn’t touched.</p>
          <div className="mt-5 flex justify-end gap-2"><button type="button" className="secondary-button" onClick={() => setBlocking(false)}>Cancel</button><button type="button" className="primary-button" disabled={busy} onClick={() => { setBlocking(false); void sender("never", true); }}>Never suggest</button></div>
        </Dialog>
      ) : null}
    </li>
  );
}

export function InboxPanel() {
  const { data, error, setError } = useInbox();
  const [kind, setKind] = useState<Entry["kind"] | "all">("all");
  const entries = (data?.entries ?? []).filter((entry) => kind === "all" || entry.kind === kind);
  const sure = entries.filter((entry) => entry.proposal?.triage?.outcome !== "maybe");
  const maybe = entries.filter((entry) => entry.proposal?.triage?.outcome === "maybe");
  return (
    <div className="max-w-3xl">
      <ErrorLine error={error} />
      <div role="group" aria-label="Show" className="mb-2 flex flex-wrap gap-1.5">
        {(["all", "email", "opportunity", "shared"] as const).map((value) => {
          const count = value === "all" ? data?.entries.length : data?.entries.filter((entry) => entry.kind === value).length;
          return <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)} className={`min-h-9 rounded-full px-3.5 text-sm font-medium ${kind === value ? "bg-sky-700 text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"}`}>{value === "all" ? "Everything" : { email: "Email", opportunity: "Opportunities", shared: "Shared" }[value]}{count ? ` ${count}` : ""}</button>;
        })}
      </div>
      {!data && !error ? <p className="mt-4 text-[15px] text-stone-600">Loading…</p> : null}
      {data && entries.length === 0 ? <p className="mt-6 text-[15px] text-stone-600">Nothing is waiting for you here.</p> : null}
      <ul className="divide-y divide-stone-200">{sure.map((entry) => <EntryRow key={entry.id} entry={entry} onError={setError} />)}</ul>
      {maybe.length > 0 ? <details className="mt-4 border-t border-stone-200 pt-4"><summary className="text-[15px] font-semibold">Less sure about these ({maybe.length})</summary><ul className="divide-y divide-stone-200">{maybe.map((entry) => <EntryRow key={entry.id} entry={entry} onError={setError} />)}</ul></details> : null}
      {data?.later.length ? <details className="mt-4 border-t border-stone-200 pt-4"><summary className="text-[15px] font-semibold">Coming back later ({data.later.length})</summary><ul className="divide-y divide-stone-200">{data.later.map((entry) => <EntryRow key={entry.id} entry={entry} onError={setError} />)}</ul></details> : null}
    </div>
  );
}

/** The newest few, beside the schedule on Today. */
export function InboxPreview() {
  const { data } = useInbox();
  if (!data || data.entries.length === 0) return null;
  return (
    <section aria-labelledby="inbox-heading">
      <div className="flex items-baseline justify-between"><h2 id="inbox-heading" className="text-xl font-bold tracking-tight">Inbox</h2><Link href="/inbox" className="text-sm font-medium text-sky-800">See all {data.entries.length}</Link></div>
      <ul className="mt-1 divide-y divide-stone-200">
        {data.entries.slice(0, 4).map((entry) => <li key={entry.id}><Link href="/inbox" className="block py-2.5 hover:underline"><span className="ryanos-clamp-2 text-[15px] font-medium text-stone-950">{entry.title}</span><span className="block truncate text-sm text-stone-600">{meta(entry)}</span></Link></li>)}
      </ul>
    </section>
  );
}
