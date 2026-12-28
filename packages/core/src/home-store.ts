import { createId, nowIso, type JsonObject, type UUID } from "@ryanos/shared";
import type { InMemoryRyanStore } from "./in-memory-store.js";
import { addDaysToKey } from "./schedule-rule.js";

/** Storage behind search, Recently deleted, the Inbox, the weekly review, practice and nudges. */

export const searchKinds = ["task", "note", "shopping", "word", "event", "shared", "chat"] as const;
export type SearchKind = (typeof searchKinds)[number];
export type SearchHit = {
  kind: SearchKind;
  id: UUID;
  title: string;
  detail?: string;
  status?: string;
  /** The task a note belongs to. */
  itemId?: UUID;
  at?: string;
};

export const deletedKinds = ["task", "note", "step", "shopping", "word"] as const;
export type DeletedKind = (typeof deletedKinds)[number];
export type DeletedRecord = { kind: DeletedKind; id: UUID; title: string; deletedAt: string; parentTitle?: string };

export const inboxKinds = ["email", "opportunity", "shared"] as const;
export type InboxKind = (typeof inboxKinds)[number];
export type InboxSnooze = { kind: InboxKind; refId: UUID; until: string };

export const wordGrades = ["again", "hard", "good", "easy"] as const;
export type WordGrade = (typeof wordGrades)[number];
export type WordReview = {
  id: UUID;
  entryId: UUID;
  grade: WordGrade;
  intervalDays: number;
  ease: number;
  reviewedAt: string;
  /** Local date the word comes back. */
  dueOn: string;
};
export type WordCard = {
  id: UUID;
  term: string;
  languageCode: string;
  definition?: string;
  translation?: string;
  pronunciation?: string;
  partOfSpeech?: string;
  notes?: string;
  last?: WordReview;
};

export type Purchase = { normalizedName: string; at: string };
export type WeeklyReview = { weekStart: string; completedAt?: string; data: JsonObject };
export type NudgeLogEntry = { key: string; sentAt: string; text: string };

export interface HomeStore {
  search(userId: UUID, query: string, limit: number): Promise<SearchHit[]>;
  listDeleted(userId: UUID, limit: number): Promise<DeletedRecord[]>;
  restore(userId: UUID, kind: DeletedKind, id: UUID): Promise<boolean>;
  listSnoozes(userId: UUID, now: string): Promise<InboxSnooze[]>;
  setSnooze(userId: UUID, snooze: Omit<InboxSnooze, "until"> & { until: string | null }): Promise<void>;
  /** Active words that have something on the back, each with its newest review. */
  listWordCards(userId: UUID): Promise<WordCard[]>;
  addWordReview(userId: UUID, review: Omit<WordReview, "id">): Promise<WordReview>;
  listPurchases(userId: UUID): Promise<Purchase[]>;
  getWeeklyReview(userId: UUID, weekStart: string): Promise<WeeklyReview | undefined>;
  saveWeeklyReview(userId: UUID, review: WeeklyReview): Promise<WeeklyReview>;
  /** Records a nudge once per key. False when that key was already used. */
  claimNudge(userId: UUID, entry: NudgeLogEntry): Promise<boolean>;
  releaseNudge(userId: UUID, key: string): Promise<void>;
  listNudges(userId: UUID, since: string): Promise<NudgeLogEntry[]>;
  /** Everything a person wrote, deleted records included. No passwords, tokens or connected accounts. */
  exportData(userId: UUID): Promise<Record<string, unknown[]>>;
}

/** Spaced repetition: a forgotten word comes back tomorrow, a known one waits longer each time. */
export function scheduleWord(
  last: Pick<WordReview, "intervalDays" | "ease"> | undefined,
  grade: WordGrade,
  today: string
): Pick<WordReview, "intervalDays" | "ease" | "dueOn"> {
  const ease = Math.min(3, Math.max(1.3, (last?.ease ?? 2.3) + { again: -0.2, hard: -0.1, good: 0, easy: 0.1 }[grade]));
  const previous = last?.intervalDays ?? 0;
  let intervalDays: number;
  if (grade === "again") intervalDays = 1;
  else if (previous === 0) intervalDays = { hard: 1, good: 2, easy: 5 }[grade];
  else intervalDays = Math.max(previous + 1, Math.round(previous * { hard: 1.2, good: ease, easy: ease * 1.4 }[grade]));
  intervalDays = Math.min(intervalDays, 365);
  return { intervalDays, ease, dueOn: addDaysToKey(today, intervalDays) };
}

/** Typical days between purchases, from at least three separate shopping days. */
export function purchaseCadence(purchaseDays: string[]): { everyDays: number; nextOn: string } | undefined {
  const days = [...new Set(purchaseDays)].sort();
  if (days.length < 3) return undefined;
  const gaps = days.slice(1).map((day, index) => (Date.parse(day) - Date.parse(days[index]!)) / 86_400_000);
  const recent = gaps.slice(-6).sort((a, b) => a - b);
  const middle = Math.floor(recent.length / 2);
  const everyDays = Math.round(recent.length % 2 ? recent[middle]! : (recent[middle - 1]! + recent[middle]!) / 2);
  return { everyDays, nextOn: addDaysToKey(days.at(-1)!, everyDays) };
}

export function searchTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
}

const optional = <K extends string>(key: K, value: string | undefined) =>
  (value ? { [key]: value } : {}) as { [P in K]?: string };

export class InMemoryHomeStore implements HomeStore {
  private readonly snoozes = new Map<string, InboxSnooze>();
  private readonly wordReviews: WordReview[] = [];
  private readonly weeklyReviews = new Map<string, WeeklyReview>();
  private readonly nudges = new Map<string, NudgeLogEntry>();

  constructor(private readonly store: InMemoryRyanStore) {}

  async search(userId: UUID, query: string, limit: number): Promise<SearchHit[]> {
    const terms = searchTerms(query);
    if (terms.length === 0) return [];
    const matches = (...texts: Array<string | undefined>) => {
      const text = texts.filter(Boolean).join(" ").toLowerCase();
      return terms.every((term) => text.includes(term));
    };
    const live = <T extends { userId: UUID; deletedAt?: string }>(values: Iterable<T>) =>
      [...values].filter((value) => value.userId === userId && value.deletedAt === undefined);
    const hits: SearchHit[] = [
      ...live(this.store.items.values()).filter((item) => matches(item.title, item.body)).map((item) => ({
        kind: "task" as const, id: item.id, title: item.title, status: item.status, at: item.updatedAt, ...optional("detail", item.body)
      })),
      ...live(this.store.itemProgressNotes.values()).filter((note) => matches(note.body)).map((note) => ({
        kind: "note" as const, id: note.id, title: note.body, itemId: note.itemId, at: note.occurredAt,
        ...optional("detail", this.store.items.get(note.itemId)?.title)
      })),
      ...live(this.store.shoppingListItems.values()).filter((item) => matches(item.name, item.note)).map((item) => ({
        kind: "shopping" as const, id: item.id, title: item.name, status: item.checkedAt ? "bought" : "to buy",
        at: item.checkedAt ?? item.createdAt, ...optional("detail", item.note)
      })),
      ...live(this.store.vocabularyEntries.values()).filter((word) => matches(word.term, word.definition, word.translation, word.notes)).map((word) => ({
        kind: "word" as const, id: word.id, title: word.term, at: word.updatedAt, ...optional("detail", word.definition ?? word.translation)
      })),
      ...live(this.store.googleCalendarEvents.values()).filter((event) => matches(event.title, event.location)).map((event) => ({
        kind: "event" as const, id: event.id, title: event.title, at: event.startAt, ...optional("detail", event.location)
      }))
    ];
    const first = terms[0]!;
    const rank = (hit: SearchHit) => (hit.title.toLowerCase().startsWith(first) ? 0 : 2) +
      (hit.status === "done" || hit.status === "cancelled" ? 1 : 0);
    return hits.sort((a, b) => rank(a) - rank(b) || (b.at ?? "").localeCompare(a.at ?? "")).slice(0, limit);
  }

  private collection(kind: DeletedKind): Map<UUID, { id: UUID; userId: UUID; deletedAt?: string; updatedAt: string }> {
    return {
      task: this.store.items,
      note: this.store.itemProgressNotes,
      step: this.store.itemChecklistItems,
      shopping: this.store.shoppingListItems,
      word: this.store.vocabularyEntries
    }[kind] as Map<UUID, { id: UUID; userId: UUID; deletedAt?: string; updatedAt: string }>;
  }

  async listDeleted(userId: UUID, limit: number): Promise<DeletedRecord[]> {
    const records: DeletedRecord[] = [];
    for (const kind of deletedKinds) {
      for (const value of this.collection(kind).values()) {
        const record = value as typeof value & { title?: string; name?: string; term?: string; body?: string; itemId?: UUID };
        if (record.userId !== userId || record.deletedAt === undefined) continue;
        const parent = kind === "note" || kind === "step" ? this.store.items.get(record.itemId!) : undefined;
        // A note or step inside a deleted task comes back with its task.
        if (parent?.deletedAt !== undefined) continue;
        records.push({
          kind, id: record.id, title: record.title ?? record.name ?? record.term ?? record.body ?? "", deletedAt: record.deletedAt,
          ...optional("parentTitle", parent?.title)
        });
      }
    }
    return records.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)).slice(0, limit);
  }

  async restore(userId: UUID, kind: DeletedKind, id: UUID): Promise<boolean> {
    const collection = this.collection(kind);
    const record = collection.get(id);
    if (!record || record.userId !== userId || record.deletedAt === undefined) return false;
    const { deletedAt: _deletedAt, ...rest } = record;
    collection.set(id, { ...rest, updatedAt: nowIso() });
    return true;
  }

  async listSnoozes(userId: UUID, now: string): Promise<InboxSnooze[]> {
    return [...this.snoozes].filter(([key, value]) => key.startsWith(`${userId}:`) && value.until > now).map(([, value]) => value);
  }

  async setSnooze(userId: UUID, snooze: Omit<InboxSnooze, "until"> & { until: string | null }): Promise<void> {
    const key = `${userId}:${snooze.kind}:${snooze.refId}`;
    if (snooze.until === null) this.snoozes.delete(key);
    else this.snoozes.set(key, { ...snooze, until: snooze.until });
  }

  async listWordCards(userId: UUID): Promise<WordCard[]> {
    return [...this.store.vocabularyEntries.values()]
      .filter((word) => word.userId === userId && word.deletedAt === undefined && word.status === "active" && (word.definition || word.translation))
      .map((word) => {
        const last = this.wordReviews.filter((review) => review.entryId === word.id).at(-1);
        return {
          id: word.id, term: word.term, languageCode: word.languageCode,
          ...optional("definition", word.definition), ...optional("translation", word.translation),
          ...optional("pronunciation", word.pronunciation), ...optional("partOfSpeech", word.partOfSpeech),
          ...optional("notes", word.notes), ...(last ? { last } : {})
        };
      });
  }

  async addWordReview(_userId: UUID, review: Omit<WordReview, "id">): Promise<WordReview> {
    const saved = { ...review, id: createId("word_review") };
    this.wordReviews.push(saved);
    return saved;
  }

  async listPurchases(userId: UUID): Promise<Purchase[]> {
    return [...this.store.shoppingListItems.values()].flatMap((item) =>
      item.userId === userId && item.checkedAt !== undefined ? [{ normalizedName: item.normalizedName, at: item.checkedAt }] : []);
  }

  async getWeeklyReview(userId: UUID, weekStart: string): Promise<WeeklyReview | undefined> {
    return this.weeklyReviews.get(`${userId}:${weekStart}`);
  }

  async saveWeeklyReview(userId: UUID, review: WeeklyReview): Promise<WeeklyReview> {
    this.weeklyReviews.set(`${userId}:${review.weekStart}`, review);
    return review;
  }

  async claimNudge(userId: UUID, entry: NudgeLogEntry): Promise<boolean> {
    const key = `${userId}:${entry.key}`;
    if (this.nudges.has(key)) return false;
    this.nudges.set(key, entry);
    return true;
  }

  async releaseNudge(userId: UUID, key: string): Promise<void> {
    this.nudges.delete(`${userId}:${key}`);
  }

  async exportData(userId: UUID): Promise<Record<string, unknown[]>> {
    const own = (values: Iterable<{ userId: UUID }>) => [...values].filter((value) => value.userId === userId);
    return {
      areas: own(this.store.areas.values()),
      projects: own(this.store.projects.values()),
      items: own(this.store.items.values()),
      item_progress_notes: own(this.store.itemProgressNotes.values()),
      item_checklist_items: own(this.store.itemChecklistItems.values()),
      recurrence_policies: own(this.store.recurrencePolicies.values()),
      recurrence_events: own(this.store.recurrenceEvents),
      shopping_list_items: own(this.store.shoppingListItems.values()),
      shopping_catalog_items: own(this.store.shoppingCatalogItems.values()),
      vocabulary_entries: own(this.store.vocabularyEntries.values()),
      vocabulary_encounters: own(this.store.vocabularyEncounters)
    };
  }

  async listNudges(userId: UUID, since: string): Promise<NudgeLogEntry[]> {
    return [...this.nudges].filter(([key, value]) => key.startsWith(`${userId}:`) && value.sentAt >= since)
      .map(([, value]) => value).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  }
}
