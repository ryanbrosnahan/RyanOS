"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useSession } from "../auth-gate";
import { api, errorText, formatMoment, localTimezone, toast } from "../client";
import { apiFetch, apiPath } from "../api-client";
import { restoreRecord } from "../task-data";
import { ErrorLine, Notice } from "../ui";

type Backup = {
  state: "not_set_up" | "ok" | "failed" | "late"; finishedAt?: string; message?: string; sizeBytes?: number;
  restoreTest?: { ok: boolean; tables: number; rows: number }; kept?: number; oldest?: string; lastGoodAt?: string;
};
type Deleted = { kind: "task" | "note" | "step" | "shopping" | "word" | "person" | "entry" | "thing" | "work"; id: string; title: string; deletedAt: string; parentTitle?: string };
type Nudges = {
  settings: { enabled: boolean; timezone: string; quietStart: string; quietEnd: string; dailyLimit: number; morning: boolean; timed: boolean; review: boolean; practice: boolean; showTitles: boolean };
  telegramLinked: boolean; recent: Array<{ key: string; sentAt: string; text: string }>;
};

const kindNames = { task: "Task", note: "Note", step: "Checklist step", shopping: "Shopping", word: "Word", person: "Person", entry: "About a person", thing: "House file", work: "Past work" };

function Section({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-4 py-8 first:pt-0 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div><h2 className="text-xl font-bold tracking-tight">{title}</h2>{detail ? <p className="mt-1 text-[15px] text-stone-600">{detail}</p> : null}</div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Backups() {
  const [backup, setBackup] = useState<Backup>();
  const [error, setError] = useState<string>();
  useEffect(() => { api<Backup>("/v1/backups").then(setBackup).catch((caught) => setError(errorText(caught))); }, []);
  if (error) return <ErrorLine error={error} />;
  if (!backup) return <p className="text-[15px] text-stone-600">Checking…</p>;
  if (backup.state === "not_set_up") return <Notice tone="problem">Nightly backups aren’t running yet. They start once the backup folder is set on the server.</Notice>;
  const facts: Array<[string, string | undefined]> = [
    ["Last good backup", backup.lastGoodAt ? formatMoment(backup.lastGoodAt) : backup.state === "ok" && backup.finishedAt ? formatMoment(backup.finishedAt) : undefined],
    ["Restore test", backup.restoreTest ? backup.restoreTest.ok ? `Passed, ${backup.restoreTest.rows.toLocaleString()} rows in ${backup.restoreTest.tables} tables matched` : "Failed" : undefined],
    ["Size", backup.sizeBytes ? `${(backup.sizeBytes / 1_048_576).toFixed(1)} MB` : undefined],
    ["Copies kept", backup.kept ? `${backup.kept}${backup.oldest ? `, going back to ${formatMoment(backup.oldest)}` : ""}` : undefined]
  ];
  return (
    <>
      {backup.state === "ok" ? <p className="text-[15px] font-medium text-sky-800">Your data was backed up and the copy was tested.</p>
        : <Notice tone="problem">{backup.state === "late" ? "The last backup is more than a day and a half old." : `The last backup didn’t work. ${backup.message ?? ""}`}</Notice>}
      <dl className="mt-3 divide-y divide-stone-200 text-[15px]">
        {facts.filter(([, value]) => value).map(([name, value]) => <div key={name} className="grid gap-x-4 py-2 sm:grid-cols-[10rem_1fr]"><dt className="text-stone-600">{name}</dt><dd>{value}</dd></div>)}
      </dl>
    </>
  );
}

function Export() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function download() {
    setBusy(true);
    setError(undefined);
    try {
      const response = await apiFetch(apiPath("/v1/export"), { cache: "no-store" });
      if (!response.ok) throw new Error(`The download didn’t work (${response.status}).`);
      const url = URL.createObjectURL(await response.blob());
      const anchor = Object.assign(document.createElement("a"), { href: url, download: `ryanos-${new Date().toISOString().slice(0, 10)}.json` });
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }
  return <><ErrorLine error={error} /><button type="button" disabled={busy} onClick={() => void download()} className="secondary-button">{busy ? "Preparing…" : "Download a copy"}</button><p className="mt-2 text-sm text-stone-600">One readable file with your tasks, notes, history, lists and words, including deleted ones. It has no passwords. Keep it somewhere private.</p></>;
}

function RecentlyDeleted() {
  const [records, setRecords] = useState<Deleted[]>();
  const [error, setError] = useState<string>();
  const [showing, setShowing] = useState(20);
  const load = useCallback(() => { api<{ records: Deleted[] }>("/v1/deleted").then((result) => setRecords(result.records)).catch((caught) => setError(errorText(caught))); }, []);
  useEffect(load, [load]);
  async function restore(record: Deleted) {
    setError(undefined);
    try { await restoreRecord(record.kind, record.id); toast(`Restored: ${record.title.slice(0, 80)}`); load(); } catch (caught) { setError(errorText(caught)); }
  }
  return (
    <>
      <ErrorLine error={error} />
      {records?.length === 0 ? <p className="text-[15px] text-stone-600">Nothing has been deleted.</p> : null}
      <ul className="divide-y divide-stone-200">
        {records?.slice(0, showing).map((record) => (
          <li key={`${record.kind}:${record.id}`} className="flex items-center gap-4 py-2.5">
            <div className="min-w-0 flex-1"><p className="ryanos-clamp-2 text-[15px] font-medium">{record.title}</p><p className="text-sm text-stone-600">{kindNames[record.kind]}{record.parentTitle ? ` on ${record.parentTitle}` : ""} · deleted {formatMoment(record.deletedAt)}</p></div>
            <button type="button" onClick={() => void restore(record)} aria-label={`Restore ${record.title}`} className="secondary-button">Restore</button>
          </li>
        ))}
      </ul>
      {records && records.length > showing ? <button type="button" onClick={() => setShowing(showing + 50)} className="secondary-button mt-3">Show more</button> : null}
    </>
  );
}

function NudgeSettings() {
  const [data, setData] = useState<Nudges>();
  const [error, setError] = useState<string>();
  useEffect(() => { api<Nudges>("/v1/nudges").then(setData).catch((caught) => setError(errorText(caught))); }, []);
  if (!data) return <ErrorLine error={error} />;
  const { settings } = data;
  async function save(patch: Partial<Nudges["settings"]>) {
    const before = data!;
    const next = { ...settings, ...patch, timezone: localTimezone() };
    setData({ ...before, settings: next });
    setError(undefined);
    try { await api("/v1/nudges", "PUT", next); } catch (caught) { setData(before); setError(errorText(caught)); }
  }
  const box = (key: "morning" | "timed" | "review" | "practice" | "showTitles", text: string) => (
    <label key={key} className="flex items-center gap-2.5 py-1 text-[15px]"><input type="checkbox" checked={settings[key]} onChange={(event) => void save({ [key]: event.target.checked })} className="h-4 w-4 accent-sky-700" />{text}</label>
  );
  return (
    <>
      <ErrorLine error={error} />
      {!data.telegramLinked ? <div className="mb-3"><Notice>Send your RyanOS bot a message on Telegram first, so it knows where to write to you.</Notice></div> : null}
      <label className="flex items-center gap-2.5 text-base font-semibold"><input type="checkbox" checked={settings.enabled} onChange={(event) => void save({ enabled: event.target.checked })} className="h-4 w-4 accent-sky-700" />Send me nudges on Telegram</label>
      {settings.enabled ? (
        <div className="mt-4 space-y-4">
          <div>{box("morning", "A short morning list of what’s due")}{box("timed", "When a task’s time of day arrives")}{box("review", "Sunday evening, when the weekly review is ready")}{box("practice", "When words are ready to practice")}</div>
          <div className="flex flex-wrap gap-4 text-sm font-medium text-stone-700">
            <label>Quiet from<input type="time" value={settings.quietStart} onChange={(event) => { if (event.target.value) void save({ quietStart: event.target.value }); }} className="field mt-1" /></label>
            <label>Quiet until<input type="time" value={settings.quietEnd} onChange={(event) => { if (event.target.value) void save({ quietEnd: event.target.value }); }} className="field mt-1" /></label>
            <label>Most per day<select value={settings.dailyLimit} onChange={(event) => void save({ dailyLimit: Number(event.target.value) })} className="field mt-1">{Array.from({ length: 10 }, (_, index) => <option key={index}>{index + 1}</option>)}</select></label>
          </div>
          <div>{box("showTitles", "Include task names")}<p className="pl-7 text-sm text-stone-600">Messages pass through Telegram’s servers. Turn this off to send only counts.</p></div>
        </div>
      ) : null}
      {data.recent.length ? <details className="mt-4"><summary className="text-sm font-medium text-sky-800">Sent in the last week</summary><ul className="mt-2 space-y-2 text-[15px]">{data.recent.map((nudge) => <li key={nudge.key}><span className="block text-sm text-stone-600">{formatMoment(nudge.sentAt)}</span><span className="whitespace-pre-line">{nudge.text}</span></li>)}</ul></details> : null}
    </>
  );
}

function Appearance() {
  const [theme, setTheme] = useState("system");
  useEffect(() => { setTheme(localStorage.getItem("ryanos-theme") ?? "system"); }, []);
  return (
    <fieldset className="flex flex-wrap gap-2"><legend className="sr-only">Appearance</legend>
      {[["system", "Match this device"], ["light", "Light"], ["dark", "Dark"]].map(([value, name]) => (
        <label key={value} className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3.5 text-[15px] ${theme === value ? "border-sky-700 bg-sky-100 font-semibold" : "border-stone-300"}`}>
          <input type="radio" name="theme" value={value} checked={theme === value} className="accent-sky-700" onChange={() => { localStorage.setItem("ryanos-theme", value!); setTheme(value!); window.dispatchEvent(new Event("ryanos-theme")); }} />{name}
        </label>
      ))}
    </fieldset>
  );
}

export function DataSettings() {
  const { role } = useSession();
  return (
    <div className="max-w-4xl divide-y divide-stone-200">
      <Section title="Backups" detail="Every night, with a test restore each time."><Backups /></Section>
      <Section title="Your own copy"><Export /></Section>
      <Section title="Recently deleted" detail="Nothing is thrown away. Put anything back from here."><RecentlyDeleted /></Section>
      <Section title="Nudges" detail="Off until you turn them on."><NudgeSettings /></Section>
      <Section title="Appearance"><Appearance /></Section>
      <Section title="More">
        <ul className="space-y-2 text-[15px] font-medium text-sky-800">
          {role === "superadmin" ? <li><Link href="/admin" className="hover:underline">Connections and system status</Link></li> : null}
          <li><Link href="/classic" className="hover:underline">The earlier Today screen</Link></li>
        </ul>
      </Section>
    </div>
  );
}
