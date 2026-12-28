import {
  addDaysToKey,
  deletedKinds,
  inboxKinds,
  localKey,
  localKeyToIso,
  scheduleHistory,
  scheduleWord,
  weekdayKeys,
  weekdayOfKey,
  wordGrades,
  searchTerms,
  type HomeStore,
  type Item,
  type PersonalKind,
  type PersonalRecords,
  type RyanStore
} from "@ryanos/core";
import type { SharedRecord } from "@ryanos/db";
import { nowIso, type JsonObject } from "@ryanos/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { readBackupStatus } from "./backup-status.js";
import { proposalView } from "./email-triage.js";
import { nudgeSettings, nudgeSettingsSchema, telegramChatId } from "./nudges.js";
import { opportunityProposalView } from "./opportunity-proposals.js";

const timezone = z.string().default("America/Chicago");
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const newWordsPerDay = 10;
const staleAfterDays = 30;

export type InboxEntry = {
  kind: (typeof inboxKinds)[number];
  id: string;
  title: string;
  detail?: string;
  from?: string;
  url?: string;
  dueAt?: string;
  priority?: string;
  createdAt: string;
  /** The full suggestion, for the detail view. */
  proposal?: unknown;
};

/** Deleted records kept outside the task tables. */
const personalKinds = { person: "person", entry: "personEntry", thing: "thing", work: "work" } as const satisfies Record<string, PersonalKind>;

/** Monday of the week a date falls in. */
export const weekStartOf = (key: string) => addDaysToKey(key, -weekdayKeys.indexOf(weekdayOfKey(key)));

export type HomeRouteOptions = {
  store: RyanStore;
  home: HomeStore;
  records: PersonalRecords;
  userId: (request: FastifyRequest) => string;
  itemView: (item: Item, timezone: string, dateKey: string) => Promise<unknown>;
  listShared?: (userId: string) => Promise<SharedRecord[]>;
};

export async function inboxEntries(options: Pick<HomeRouteOptions, "store" | "home" | "listShared">, userId: string) {
  const [emails, opportunities, shared, snoozes] = await Promise.all([
    options.store.listEmailActionProposals({ userId, status: "proposed", limit: 100 }),
    options.store.listOpportunityProposals({ userId, status: "proposed", limit: 100 }),
    options.listShared?.(userId) ?? Promise.resolve([]),
    options.home.listSnoozes(userId, nowIso())
  ]);
  const snoozed = new Map(snoozes.map((snooze) => [`${snooze.kind}:${snooze.refId}`, snooze.until]));
  const all: InboxEntry[] = [
    ...await Promise.all(emails.map(async (proposal): Promise<InboxEntry> => {
      const view = await proposalView(options.store, proposal);
      const from = view.source?.metadata.gmail;
      const sender = from && typeof from === "object" && !Array.isArray(from) && typeof from.from === "string" ? from.from : undefined;
      return {
        kind: "email", id: proposal.id, title: proposal.title, createdAt: proposal.createdAt, priority: proposal.priority, proposal: view,
        ...(proposal.body ?? proposal.rationale ? { detail: proposal.body ?? proposal.rationale! } : {}),
        ...(sender ? { from: sender } : {}),
        ...(view.source?.url ? { url: view.source.url } : {}),
        ...(proposal.dueAt ? { dueAt: proposal.dueAt } : {})
      };
    })),
    ...await Promise.all(opportunities.map(async (proposal): Promise<InboxEntry> => ({
      kind: "opportunity", id: proposal.id, title: proposal.title, createdAt: proposal.createdAt, priority: proposal.priority,
      proposal: await opportunityProposalView(options.store, proposal),
      ...(proposal.summary ? { detail: proposal.summary } : {}),
      ...(proposal.decisionBy ?? proposal.dueAt ? { dueAt: proposal.decisionBy ?? proposal.dueAt! } : {})
    }))),
    ...shared.filter((row) => row.review === "unreviewed").map((row): InboxEntry => {
      const caption = [row.manual.caption, row.result.caption].find((value): value is string => typeof value === "string" && value.trim() !== "");
      return {
        kind: "shared", id: row.id, title: caption?.trim().split("\n")[0]!.slice(0, 140) || "Shared link", url: row.url,
        createdAt: new Date(row.created_at).toISOString(), ...(caption ? { detail: caption } : {})
      };
    })
  ];
  all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    entries: all.filter((entry) => !snoozed.has(`${entry.kind}:${entry.id}`)),
    later: all.flatMap((entry) => {
      const until = snoozed.get(`${entry.kind}:${entry.id}`);
      return until === undefined ? [] : [{ ...entry, until }];
    })
  };
}

export function registerHomeRoutes(app: FastifyInstance, options: HomeRouteOptions) {
  const { store, home, records, userId } = options;

  app.get("/v1/search", async (request) => {
    const query = z.object({ q: z.string().max(200).default(""), limit: z.coerce.number().int().min(1).max(100).default(30) }).parse(request.query);
    const user = userId(request);
    const [found, people, things] = await Promise.all([
      home.search(user, query.q, query.limit), records.list(user, "person"), records.list(user, "thing")
    ]);
    const terms = searchTerms(query.q);
    const matches = (...texts: Array<string | undefined>) => {
      const text = texts.filter(Boolean).join(" ").toLowerCase();
      return terms.length > 0 && terms.every((term) => text.includes(term));
    };
    const named = [
      ...people.filter((person) => matches(person.name, person.relation, person.notes))
        .map((person) => ({ kind: "person", id: person.id, title: person.name, detail: person.relation })),
      ...things.filter((thing) => matches(thing.name, thing.room, thing.model, thing.notes, ...thing.parts.flatMap((part) => [part.name, part.size])))
        .map((thing) => ({ kind: "thing", id: thing.id, title: thing.name, detail: thing.model ?? thing.room }))
    ];
    return { query: query.q, hits: [...named, ...found].slice(0, query.limit) };
  });

  app.get("/v1/counts", async (request) => {
    const query = z.object({ timezone }).parse(request.query);
    const user = userId(request);
    const [open, inbox, practice, list] = await Promise.all([
      openItems(user),
      inboxEntries(options, user),
      practiceQueue(user, localKey(nowIso(), query.timezone), query.timezone),
      store.getDefaultShoppingList(user)
    ]);
    const shopping = await store.listShoppingItems({ userId: user, listId: list.id, limit: 200 });
    const areas: Record<string, number> = {};
    const projects: Record<string, number> = {};
    for (const item of open) {
      if (item.areaId) areas[item.areaId] = (areas[item.areaId] ?? 0) + 1;
      if (item.projectId) projects[item.projectId] = (projects[item.projectId] ?? 0) + 1;
    }
    return {
      areas,
      projects,
      unassigned: open.filter((item) => !item.areaId).length,
      inbox: inbox.entries.length,
      practice: practice.cards.length,
      shopping: shopping.filter((item) => item.checkedAt === undefined).length
    };
  });

  app.get("/v1/deleted", async (request) => {
    const user = userId(request);
    const kinds = Object.keys(personalKinds) as Array<keyof typeof personalKinds>;
    const personal = await Promise.all(kinds.map(async (kind) =>
      (await records.list(user, personalKinds[kind], {}, { includeDeleted: true })).filter((record) => record.deletedAt !== undefined)
        .map((record) => ({ kind, id: record.id, deletedAt: record.deletedAt!, title: "name" in record ? record.name : "what" in record ? record.what : "body" in record ? record.body : "" }))));
    return {
      records: [...await home.listDeleted(user, 300), ...personal.flat()].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)).slice(0, 300)
    };
  });

  app.post("/v1/deleted/:kind/:id/restore", async (request, reply) => {
    const params = z.object({ kind: z.enum([...deletedKinds, "person", "entry", "thing", "work"]), id: z.string().min(1) }).parse(request.params);
    const user = userId(request);
    const { kind } = params;
    const restored = kind === "person" || kind === "entry" || kind === "thing" || kind === "work"
      ? await records.update(user, personalKinds[kind], params.id, { deletedAt: null })
      : await home.restore(user, kind, params.id);
    if (!restored) {
      reply.code(404);
      return { error: "Nothing to restore. It may already be back." };
    }
    await store.addAuditLog({
      userId: user, actorType: "user", action: "record.restore", targetType: params.kind, targetId: params.id,
      status: "success", request: {}, result: {}, metadata: {}
    });
    return { restored: true };
  });

  app.get("/v1/inbox", async (request) => inboxEntries(options, userId(request)));

  app.post("/v1/inbox/:kind/:id/snooze", async (request) => {
    const params = z.object({ kind: z.enum(inboxKinds), id: z.string().uuid().or(z.string().regex(/^[a-z_]+_[0-9a-f-]{36}$/)) }).parse(request.params);
    const body = z.object({ until: z.string().refine((value) => Number.isFinite(Date.parse(value)), "Invalid date").nullable() }).parse(request.body);
    await home.setSnooze(userId(request), { kind: params.kind, refId: params.id, until: body.until });
    return { until: body.until };
  });

  async function practiceQueue(user: string, today: string, zone: string) {
    const cards = await home.listWordCards(user);
    const startedToday = cards.filter((card) => card.last && localKey(card.last.reviewedAt, zone) === today).length;
    const due = cards.filter((card) => card.last !== undefined && card.last.dueOn <= today)
      .sort((a, b) => a.last!.dueOn.localeCompare(b.last!.dueOn));
    const fresh = cards.filter((card) => card.last === undefined);
    return {
      cards: [...due, ...fresh.slice(0, Math.max(0, newWordsPerDay - startedToday))],
      total: cards.length,
      learned: cards.filter((card) => (card.last?.intervalDays ?? 0) >= 21).length,
      doneToday: startedToday
    };
  }

  app.get("/v1/practice", async (request) => {
    const query = z.object({ timezone }).parse(request.query);
    return practiceQueue(userId(request), localKey(nowIso(), query.timezone), query.timezone);
  });

  app.post("/v1/practice/:entryId", async (request, reply) => {
    const { entryId } = z.object({ entryId: z.string().min(1) }).parse(request.params);
    const body = z.object({ grade: z.enum(wordGrades), timezone }).parse(request.body);
    const user = userId(request);
    const card = (await home.listWordCards(user)).find((candidate) => candidate.id === entryId);
    if (!card) {
      reply.code(404);
      return { error: "Word not found" };
    }
    const today = localKey(nowIso(), body.timezone);
    const review = await home.addWordReview(user, {
      entryId, grade: body.grade, reviewedAt: nowIso(), ...scheduleWord(card.last, body.grade, today)
    });
    return { review };
  });

  app.get("/v1/review", async (request) => {
    const query = z.object({ timezone, weekStart: dateKey.optional() }).parse(request.query);
    const user = userId(request);
    const today = localKey(nowIso(), query.timezone);
    const weekStart = weekStartOf(query.weekStart ?? today);
    const start = localKeyToIso(weekStart, query.timezone, "00:00");
    const end = localKeyToIso(addDaysToKey(weekStart, 7), query.timezone, "00:00");
    const nextEnd = localKeyToIso(addDaysToKey(weekStart, 14), query.timezone, "00:00");
    const lastStart = localKeyToIso(addDaysToKey(weekStart, -7), query.timezone, "00:00");
    const [saved, done, lastWeek, open, events, inbox, areas] = await Promise.all([
      home.getWeeklyReview(user, weekStart),
      store.listItems({ userId: user, statuses: [], completedAfter: start, completedBefore: end, limit: 200 }),
      store.listItems({ userId: user, statuses: [], completedAfter: lastStart, completedBefore: start, limit: 200 }),
      openItems(user),
      store.listGoogleCalendarEvents({ userId: user, startsBefore: nextEnd, endsAfter: end }),
      inboxEntries(options, user),
      store.listAreas(user)
    ]);
    const kept = new Set(Array.isArray(saved?.data.kept) ? saved.data.kept.filter((id): id is string => typeof id === "string") : []);
    const staleBefore = localKeyToIso(addDaysToKey(today, -staleAfterDays), query.timezone, "00:00");
    const week = Array.from({ length: 7 }, (_, index) => addDaysToKey(weekStart, index));
    const routines = (await Promise.all(open.map(async (item) => {
      const policy = await store.findRecurrencePolicyForItem(item.id);
      if (!policy) return undefined;
      const completions = new Set(scheduleHistory(await store.listRecurrenceEvents(policy.id), query.timezone).completions);
      return {
        id: item.id,
        title: item.title,
        days: week.map((day) => ({ date: day, done: completions.has(day) })),
        ...(policy.targetCount === undefined ? {} : { target: policy.targetCount })
      };
    }))).filter((routine) => routine !== undefined);
    const repeating = new Set(routines.map((routine) => routine.id));
    const byArea = new Map<string, number>();
    for (const item of done) {
      const name = areas.find((area) => area.id === item.areaId)?.name ?? "No area";
      byArea.set(name, (byArea.get(name) ?? 0) + 1);
    }
    const dueNextWeek = open.filter((item) => item.dueAt !== undefined && item.dueAt >= end && item.dueAt < nextEnd);
    const stuck = open.filter((item) => !kept.has(item.id) && !repeating.has(item.id) &&
      ((item.dueAt !== undefined && item.dueAt < localKeyToIso(today, query.timezone, "00:00")) || item.updatedAt < staleBefore));
    return {
      weekStart,
      completedAt: saved?.completedAt,
      notes: typeof saved?.data.notes === "string" ? saved.data.notes : "",
      done: done.map((item) => ({ id: item.id, title: item.title, completedAt: item.completedAt })),
      lastWeekDone: lastWeek.length,
      byArea: [...byArea].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      routines,
      stuck: stuck.map((item) => ({ id: item.id, title: item.title, dueAt: item.dueAt, updatedAt: item.updatedAt })),
      nextWeek: {
        events: events.filter((event) => event.status !== "cancelled")
          .sort((a, b) => a.startAt.localeCompare(b.startAt)).slice(0, 60)
          .map((event) => ({ id: event.id, title: event.title, startAt: event.startAt, allDay: event.allDay })),
        days: week.map((day) => addDaysToKey(day, 7)).map((day) => ({
          date: day, due: dueNextWeek.filter((item) => localKey(item.dueAt!, query.timezone) === day).length
        })),
        due: dueNextWeek.map((item) => ({ id: item.id, title: item.title, dueAt: item.dueAt }))
      },
      inbox: inbox.entries.length
    };
  });

  async function openItems(user: string): Promise<Item[]> {
    const items: Item[] = [];
    for (let offset = 0; offset < 2_000; offset += 200) {
      const page = await store.listItems({ userId: user, limit: 200, offset });
      items.push(...page);
      if (page.length < 200) break;
    }
    return items;
  }

  app.post("/v1/review", async (request) => {
    const body = z.object({
      weekStart: dateKey, keep: z.string().min(1).optional(), notes: z.string().max(10_000).optional(), complete: z.boolean().optional()
    }).parse(request.body);
    const user = userId(request);
    const weekStart = weekStartOf(body.weekStart);
    const saved = await home.getWeeklyReview(user, weekStart);
    const data: JsonObject = { ...saved?.data };
    if (body.keep !== undefined) data.kept = [...new Set([...(Array.isArray(data.kept) ? data.kept : []), body.keep])];
    if (body.notes !== undefined) data.notes = body.notes;
    const completedAt = body.complete === true ? nowIso() : body.complete === false ? undefined : saved?.completedAt;
    return home.saveWeeklyReview(user, { weekStart, data, ...(completedAt ? { completedAt } : {}) });
  });

  app.get("/v1/nudges", async (request) => {
    const user = userId(request);
    return {
      settings: await nudgeSettings(store, user),
      telegramLinked: (await telegramChatId(store, user)) !== undefined,
      recent: (await home.listNudges(user, new Date(Date.now() - 7 * 86_400_000).toISOString())).slice(0, 20)
    };
  });

  app.put("/v1/nudges", async (request) => {
    const body = request.body as Record<string, unknown>;
    const { userId: _userId, ...input } = body;
    const settings = nudgeSettingsSchema.parse(input);
    const { enabled, ...metadata } = settings;
    await store.upsertUserIntegrationSetting({ userId: userId(request), integrationId: "nudges", enabled, metadata });
    return { settings };
  });

  app.get("/v1/export", async (request, reply) => {
    const exportedAt = nowIso();
    reply.header("Cache-Control", "no-store");
    reply.header("Content-Disposition", `attachment; filename="ryanos-${exportedAt.slice(0, 10)}.json"`);
    return { exportedAt, data: await home.exportData(userId(request)) };
  });

  app.get("/v1/backups", async () => readBackupStatus());
}
