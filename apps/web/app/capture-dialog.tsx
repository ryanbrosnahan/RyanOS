"use client";

import { Mic, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiFetch, apiPath } from "./api-client";
import { api, errorText, localTimezone, refreshLists, toast } from "./client";
import { Dialog, ErrorLine, Notice } from "./ui";

type Draft = { kind: "task" | "shopping"; title: string; quantity?: string; dueOn?: string };
const longest = 170;

/** Say or type several things at once, check how they were split, then save. */
export function CaptureDialog({ onClose }: { onClose: () => void }) {
  const [speech, setSpeech] = useState<boolean>();
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>();
  const [seconds, setSeconds] = useState<number>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const recorder = useRef<MediaRecorder | undefined>(undefined);
  const closed = useRef(false);

  useEffect(() => { api<{ speech: boolean }>("/v1/capture").then((result) => setSpeech(result.speech)).catch(() => setSpeech(false)); }, []);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
    };
  }, []);
  const recording = seconds !== undefined;
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setSeconds((value) => (value ?? 0) + 1), 1_000);
    return () => window.clearInterval(timer);
  }, [recording]);
  useEffect(() => { if ((seconds ?? 0) >= longest) recorder.current?.stop(); }, [seconds]);

  async function record() {
    setError(undefined);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const parts: Blob[] = [];
      const next = new MediaRecorder(stream);
      recorder.current = next;
      next.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
      next.onstop = () => {
        for (const track of stream.getTracks()) track.stop();
        setSeconds(undefined);
        if (!closed.current) void transcribe(new Blob(parts, { type: next.mimeType || "audio/webm" }));
      };
      next.start();
      setSeconds(0);
    } catch { setError("The microphone is not available. Allow it in your browser, or type the list."); }
  }
  async function transcribe(audio: Blob) {
    setBusy("Turning speech into text…");
    try {
      const response = await apiFetch(apiPath("/v1/capture/transcribe"), { method: "POST", headers: { "content-type": audio.type }, body: audio });
      const payload = await response.json().catch(() => ({})) as { text?: string; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "That recording could not be turned into text.");
      if (!payload.text) throw new Error("No words were heard. Try again a little closer to the microphone.");
      const heard = [text.trim(), payload.text].filter(Boolean).join("\n");
      setText(heard);
      await split(heard);
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(undefined); }
  }
  async function split(value: string) {
    setBusy("Splitting the list…");
    setError(undefined);
    try {
      const result = await api<{ drafts: Draft[] }>("/v1/capture/split", "POST", { text: value, timezone: localTimezone() });
      if (result.drafts.length === 0) throw new Error("Nothing to save was found in that.");
      setDrafts(result.drafts);
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(undefined); }
  }
  async function save() {
    const ready = (drafts ?? []).filter((draft) => draft.title.trim());
    if (!ready.length) return;
    setBusy("Saving…");
    setError(undefined);
    try {
      const { saved, failed } = await api<{ saved: Array<{ kind: Draft["kind"]; id: string }>; failed: string[] }>("/v1/capture/save", "POST", { drafts: ready, timezone: localTimezone() });
      refreshLists();
      toast(`Saved ${saved.length} ${saved.length === 1 ? "thing" : "things"}`, async () => {
        for (const entry of saved) {
          await api(entry.kind === "task" ? `/v1/items/${entry.id}` : `/v1/shopping/items/${entry.id}`, entry.kind === "task" ? "DELETE" : "PATCH", entry.kind === "task" ? {} : { deleted: true });
        }
        refreshLists();
      });
      if (failed.length) {
        setDrafts(ready.filter((draft) => failed.includes(draft.title)));
        setError("These could not be saved. Change them and try again.");
      } else onClose();
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(undefined); }
  }
  const change = (index: number, patch: Partial<Draft>) => setDrafts((current) => current?.map((draft, at) => at === index ? { ...draft, ...patch } : draft));

  return (
    <Dialog title={drafts ? "Check the list" : "Speak a list"} onClose={onClose} wide>
      <ErrorLine error={error} />
      {drafts ? (
        <>
          <ul className="divide-y divide-stone-200">
            {drafts.map((draft, index) => (
              <li key={index} className="flex flex-wrap items-center gap-2 py-2.5">
                <select aria-label={`Where “${draft.title}” goes`} value={draft.kind} onChange={(event) => change(index, { kind: event.target.value as Draft["kind"] })} className="field mt-0 w-auto"><option value="task">Task</option><option value="shopping">Shopping</option></select>
                <input aria-label="Name" value={draft.title} maxLength={300} onChange={(event) => change(index, { title: event.target.value })} className="field mt-0 min-w-40 flex-1" />
                {draft.kind === "task" ? (
                  <input type="date" aria-label={`Due date for ${draft.title}`} value={draft.dueOn ?? ""} onChange={(event) => setDrafts((current) => current?.map((entry, at) => {
                    if (at !== index) return entry;
                    const { dueOn: _dueOn, ...rest } = entry;
                    return event.target.value ? { ...rest, dueOn: event.target.value } : rest;
                  }))} className="field mt-0 w-40" />
                ) : null}
                <button type="button" onClick={() => setDrafts(drafts.filter((_draft, at) => at !== index))} aria-label={`Leave out ${draft.title}`} className="icon-button border-0"><X className="h-4 w-4" aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex items-center justify-end gap-2">
            {busy ? <span role="status" className="mr-auto text-sm text-stone-600">{busy}</span> : null}
            <button type="button" onClick={() => setDrafts(undefined)} className="secondary-button">Back</button>
            <button type="button" disabled={busy !== undefined || drafts.length === 0} onClick={() => void save()} className="primary-button">Save {drafts.length}</button>
          </div>
        </>
      ) : (
        <>
          {speech ? (
            <div className="mb-4 flex items-center gap-4">
              <button type="button" disabled={busy !== undefined} onClick={() => recording ? recorder.current?.stop() : void record()} aria-label={recording ? "Stop recording" : "Start recording"}
                className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-50 ${recording ? "bg-rose-700" : "bg-sky-700"}`}>
                {recording ? <Square className="h-6 w-6 fill-current" aria-hidden="true" /> : <Mic className="h-7 w-7" aria-hidden="true" />}
              </button>
              <p role="status" className="text-[15px] text-stone-700">
                {busy ?? (recording ? `Listening, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}. Tap to stop.` : "Tap, then say everything on your mind. The recording is turned into text on your own server and then deleted.")}
              </p>
            </div>
          ) : speech === false ? <div className="mb-4"><Notice>Speech is not set up on the server yet. Type or paste the list, or use your keyboard’s microphone.</Notice></div> : null}
          <label className="block text-sm font-medium text-stone-700">The list
            <textarea rows={5} maxLength={10_000} value={text} onChange={(event) => setText(event.target.value)} placeholder="Call the dentist tomorrow, buy milk and eggs, fix the back door" className="field h-auto py-2" />
          </label>
          <div className="mt-4 flex items-center justify-end gap-2">
            {busy && !speech ? <span role="status" className="mr-auto text-sm text-stone-600">{busy}</span> : null}
            <button type="button" onClick={onClose} className="secondary-button">Cancel</button>
            <button type="button" disabled={!text.trim() || busy !== undefined || recording} onClick={() => void split(text)} className="primary-button">Split it up</button>
          </div>
        </>
      )}
    </Dialog>
  );
}
