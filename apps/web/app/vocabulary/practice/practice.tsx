"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorText, formatDay, localTimezone, refreshLists } from "../../client";
import { ErrorLine } from "../../ui";

type Card = {
  id: string; term: string; languageCode: string; definition?: string; translation?: string; pronunciation?: string; partOfSpeech?: string; notes?: string;
  last?: { intervalDays: number };
};
type Queue = { cards: Card[]; total: number; learned: number; doneToday: number };

const grades = [
  { grade: "again", label: "Forgot", key: "1" }, { grade: "hard", label: "Hard", key: "2" },
  { grade: "good", label: "Knew it", key: "3" }, { grade: "easy", label: "Easy", key: "4" }
] as const;

export function Practice() {
  const [cards, setCards] = useState<Card[]>();
  const [stats, setStats] = useState<Omit<Queue, "cards">>();
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const [lastNote, setLastNote] = useState("");
  const [error, setError] = useState<string>();
  const card = cards?.[0];

  useEffect(() => {
    api<Queue>(`/v1/practice?timezone=${encodeURIComponent(localTimezone())}`)
      .then(({ cards: queue, ...rest }) => { setCards(queue); setStats(rest); }).catch((caught) => setError(errorText(caught)));
  }, []);

  const answer = useCallback(async (grade: (typeof grades)[number]["grade"]) => {
    if (!card || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const { review } = await api<{ review: { dueOn: string } }>(`/v1/practice/${card.id}`, "POST", { grade, timezone: localTimezone() });
      // A forgotten word comes round again at the end of this session.
      setCards((queue) => queue && (grade === "again" ? [...queue.slice(1), queue[0]!] : queue.slice(1)));
      setLastNote(grade === "again" ? `${card.term} will come up again in this session.` : `${card.term} comes back ${formatDay(review.dueOn)}.`);
      if (grade !== "again") setDone((count) => count + 1);
      setShown(false);
      refreshLists();
    } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }, [card, busy]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector("dialog[open]") || (event.target as HTMLElement).closest("input,textarea,select")) return;
      if (!shown) {
        if ((event.key === " " || event.key === "Enter") && !(event.target as HTMLElement).closest("a,button")) { event.preventDefault(); setShown(true); }
        return;
      }
      const match = grades.find((option) => option.key === event.key);
      if (match) void answer(match.grade);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, answer]);

  return (
    <div className="mx-auto max-w-xl">
      <ErrorLine error={error} />
      {!cards && !error ? <p className="text-[15px] text-stone-600">Loading…</p> : null}
      {cards && !card ? (
        <div className="py-10 text-center">
          <h2 className="text-2xl font-bold tracking-tight">{done > 0 ? "That’s everything for today." : stats?.total ? "Nothing to practice right now." : "No words to practice yet."}</h2>
          <p className="mt-2 text-[15px] text-stone-600">
            {done > 0 ? `You went through ${done} word${done === 1 ? "" : "s"}.` : stats?.total ? "Words show up here on the day they are due." : "A word needs a definition, a translation or a note before it can be practiced."}
          </p>
          <Link href="/vocabulary" className="secondary-button mt-6">{stats?.total ? "See all words" : "Add words"}</Link>
        </div>
      ) : null}
      {card ? (
        <>
          <p className="mb-3 text-sm text-stone-600">{cards!.length} left{stats ? `, ${stats.learned} of ${stats.total} words well known` : ""}</p>
          <div className="flex min-h-80 flex-col items-center justify-center rounded-2xl border border-stone-300 bg-white px-6 py-10 text-center">
            <p lang={card.languageCode} className="break-words text-4xl font-bold tracking-tight text-stone-950">{card.term}</p>
            {card.pronunciation ? <p className="mt-2 text-[15px] text-stone-600">{card.pronunciation}</p> : null}
            {shown ? (
              <div className="mt-6 space-y-2 border-t border-stone-200 pt-6 text-lg leading-7 text-stone-800">
                {card.partOfSpeech ? <p className="text-[15px] text-stone-600">{card.partOfSpeech}</p> : null}
                {card.translation ? <p className="font-semibold">{card.translation}</p> : null}
                {card.definition ? <p>{card.definition}</p> : null}
                {card.notes ? <p className="whitespace-pre-line text-[15px] text-stone-600">{card.notes}</p> : null}
              </div>
            ) : null}
          </div>
          {shown ? (
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {grades.map((option) => (
                <button key={option.grade} type="button" disabled={busy} onClick={() => void answer(option.grade)} className={`${option.grade === "good" ? "primary-button" : "secondary-button"} h-12`}>
                  {option.label}<span className="hidden text-sm opacity-70 sm:inline" aria-hidden="true">{option.key}</span>
                </button>
              ))}
            </div>
          ) : <button type="button" onClick={() => setShown(true)} className="primary-button mt-4 h-12 w-full">Show the answer</button>}
        </>
      ) : null}
      <p aria-live="polite" className="mt-4 min-h-6 text-center text-sm text-stone-600">{lastNote}</p>
    </div>
  );
}
