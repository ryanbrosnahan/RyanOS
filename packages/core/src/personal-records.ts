import { createId, nowIso, type UUID } from "@ryanos/shared";

/**
 * Small records a person adds around their tasks: dose logs, people, things in
 * the house, tags. They share one store because they are all kept the same way:
 * owned by one person, edited in place, and never erased, only marked deleted.
 */
export const logFields = ["site", "weight", "feeling"] as const;
export type LogField = (typeof logFields)[number];

/** Settings that only some tasks have. One row per task, made when first needed. */
export type TaskExtras = {
  id: UUID;
  itemId: UUID;
  /** What to ask for each time the task is done. */
  logFields: LogField[];
  /** Off means ticked steps clear themselves when a repeating task is done. */
  keepSteps: boolean;
  /** Local "HH:MM" for a phone reminder on the day the task is due. */
  remindAt?: string;
  waitingFor?: string;
  followUpOn?: string;
  /** The task that has to be finished before this one shows up. */
  afterItemId?: UUID;
  personId?: UUID;
  thingId?: UUID;
};
export type RoundStep = { id: UUID; title: string; checkedAt?: string };
/** How a checklist looked when a repeating task was done, before it was cleared. */
export type ChecklistRound = { id: UUID; itemId: UUID; occurredOn: string; steps: RoundStep[]; restoredAt?: string };
export type RoutineLog = {
  id: UUID;
  itemId: UUID;
  occurredOn: string;
  happenedAt: string;
  site?: string;
  weight?: number;
  weightUnit?: "lb" | "kg";
  /** 1 (bad) to 5 (great). */
  feeling?: number;
  note?: string;
};
export type Person = {
  id: UUID;
  name: string;
  relation?: string;
  birthMonth?: number;
  birthDay?: number;
  birthYear?: number;
  contact?: string;
  notes?: string;
  /** Say hello at least this often. */
  keepInTouchDays?: number;
};
export type PersonEntry = { id: UUID; personId: UUID; kind: "contact" | "gift" | "note"; body: string; occurredOn: string; givenOn?: string };
export type HousePart = { name: string; size?: string };
export type HouseLink = { label: string; url: string };
export type HouseThing = {
  id: UUID;
  name: string;
  room?: string;
  model?: string;
  serial?: string;
  boughtOn?: string;
  warrantyUntil?: string;
  notes?: string;
  parts: HousePart[];
  links: HouseLink[];
};
export type HouseWork = { id: UUID; thingId: UUID; doneOn: string; what: string; who?: string; cost?: number };
export type TaskTag = { id: UUID; itemId: UUID; token: string; label?: string; lastTappedAt?: string };

export type PersonalRecordMap = {
  extras: TaskExtras;
  round: ChecklistRound;
  log: RoutineLog;
  person: Person;
  personEntry: PersonEntry;
  thing: HouseThing;
  work: HouseWork;
  tag: TaskTag;
};
export type PersonalKind = keyof PersonalRecordMap;
export type Stamped<T> = T & { createdAt: string; updatedAt: string; deletedAt?: string };
/** Null clears a field; leaving it out keeps it. */
export type RecordPatch<T> = { [K in Exclude<keyof T, "id">]?: T[K] | null | undefined } & { deletedAt?: string | null };

export interface PersonalRecords {
  list<K extends PersonalKind>(
    userId: UUID, kind: K, where?: Partial<PersonalRecordMap[K]>, options?: { includeDeleted?: boolean }
  ): Promise<Array<Stamped<PersonalRecordMap[K]>>>;
  create<K extends PersonalKind>(userId: UUID, kind: K, data: Omit<PersonalRecordMap[K], "id">): Promise<Stamped<PersonalRecordMap[K]>>;
  /** Undefined when the record is not this person's. */
  update<K extends PersonalKind>(
    userId: UUID, kind: K, id: UUID, patch: RecordPatch<PersonalRecordMap[K]>
  ): Promise<Stamped<PersonalRecordMap[K]> | undefined>;
}

export class InMemoryPersonalRecords implements PersonalRecords {
  private readonly rows = new Map<UUID, { userId: UUID; kind: PersonalKind; value: Stamped<{ id: UUID }> }>();

  async list<K extends PersonalKind>(
    userId: UUID, kind: K, where: Partial<PersonalRecordMap[K]> = {}, options: { includeDeleted?: boolean } = {}
  ): Promise<Array<Stamped<PersonalRecordMap[K]>>> {
    return [...this.rows.values()]
      .filter((row) => row.userId === userId && row.kind === kind)
      .map((row) => row.value as Stamped<PersonalRecordMap[K]>)
      .filter((value) => (options.includeDeleted || value.deletedAt === undefined) &&
        Object.entries(where).every(([key, wanted]) => value[key as keyof typeof value] === wanted));
  }

  async create<K extends PersonalKind>(userId: UUID, kind: K, data: Omit<PersonalRecordMap[K], "id">): Promise<Stamped<PersonalRecordMap[K]>> {
    const now = nowIso();
    const filled = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== null && value !== undefined));
    const value = { ...filled, id: createId(kind), createdAt: now, updatedAt: now } as unknown as Stamped<PersonalRecordMap[K]>;
    this.rows.set(value.id, { userId, kind, value });
    return value;
  }

  async update<K extends PersonalKind>(
    userId: UUID, kind: K, id: UUID, patch: RecordPatch<PersonalRecordMap[K]>
  ): Promise<Stamped<PersonalRecordMap[K]> | undefined> {
    const row = this.rows.get(id);
    if (!row || row.userId !== userId || row.kind !== kind) return undefined;
    const changes = Object.entries(patch).filter(([, value]) => value !== undefined);
    const merged = Object.fromEntries(Object.entries({ ...row.value, ...Object.fromEntries(changes), updatedAt: nowIso() })
      .filter(([, value]) => value !== null));
    row.value = merged as Stamped<{ id: UUID }>;
    return row.value as Stamped<PersonalRecordMap[K]>;
  }
}
