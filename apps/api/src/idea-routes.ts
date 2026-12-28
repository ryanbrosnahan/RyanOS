import { randomBytes } from "node:crypto";
import {
  localKey,
  localKeyToIso,
  logFields,
  weekdayKeys,
  weekdayOfKey,
  addDaysToKey,
  type Item,
  type PersonalRecords,
  type RecurrenceState,
  type RyanStore
} from "@ryanos/core";
import type { AiProvider, ToolRegistry, ToolResult } from "@ryanos/ai";
import { nowIso } from "@ryanos/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { generateTimeBlockSchedule, localTime, normalizeTimeBlockRule } from "./calendar-scheduling.js";
import { draftSchema, splitCapture, transcribeRecording } from "./capture.js";
import type { SharedTranscriber } from "./shared-capture.js";
import { saveTaskExtras, taskExtras, upcomingReminders } from "./task-extras.js";

const zone = z.string().default("America/Chicago");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const id = z.string().min(1);
const words = (max: number) => z.string().trim().max(max).transform((value) => value || null).nullable().optional();
const daySettings = z.object({ start: clock.default("09:00"), end: clock.default("21:00") });

/** The parts of the task view used here. */
export type TaskView = {
  id: string; title: string; status: string; starred: boolean; priority: string; dueAt?: string; estimateMinutes?: number;
  blockedBy?: { id: string; title: string };
  completion: { completedToday: boolean };
  recurrence?: { state?: RecurrenceState | undefined; week: { days: Array<{ date: string; status: string }> } };
};

export function registerIdeaRoutes(app: FastifyInstance, options: {
  store: RyanStore;
  records: PersonalRecords;
  tools: ToolRegistry;
  userId: (request: FastifyRequest) => string;
  itemView: (item: Item, timezone: string, dateKey: string) => Promise<TaskView>;
  /** Everything due, late or starred on a day. */
  todaysTasks: (userId: string, timezone: string, dateKey: string) => Promise<TaskView[]>;
  ai: (userId: string) => Promise<AiProvider | undefined>;
  transcriber?: SharedTranscriber;
}) {
  const { store, records, tools, userId } = options;
  const problem = (message: string) => ({ error: message });

  async function ownItem(request: FastifyRequest, reply: FastifyReply): Promise<Item | undefined> {
    const { itemId } = z.object({ itemId: id }).parse(request.params);
    const match = (await store.searchItems(userId(request), itemId, 1))[0];
    if (match?.record.id === itemId) return match.record;
    reply.code(404);
    return undefined;
  }
  const missing = problem("Task not found");

  app.put("/v1/items/:itemId/extras", async (request, reply) => {
    const { timezone, ...patch } = z.object({
      timezone: zone,
      logFields: z.array(z.enum(logFields)).max(logFields.length).optional(),
      keepSteps: z.boolean().optional(),
      remindAt: clock.nullable().optional(),
      waitingFor: words(200),
      followUpOn: day.nullable().optional(),
      afterItemId: id.nullable().optional(),
      personId: id.nullable().optional(),
      thingId: id.nullable().optional()
    }).parse(request.body);
    const item = await ownItem(request, reply);
    if (!item) return missing;
    const user = userId(request);
    if (patch.personId && !(await records.list(user, "person", { id: patch.personId })).length) return reply.code(400).send(problem("That person is not in your list."));
    if (patch.thingId && !(await records.list(user, "thing", { id: patch.thingId })).length) return reply.code(400).send(problem("That is not in the house file."));
    if (patch.afterItemId) {
      const before = (await store.searchItems(user, patch.afterItemId, 1))[0]?.record;
      if (before?.id !== patch.afterItemId) return reply.code(400).send(problem("The earlier task was not found."));
      if (await store.findRecurrencePolicyForItem(before.id)) return reply.code(400).send(problem("A repeating task is never finished, so nothing can wait for it."));
      const seen = new Set([item.id]);
      for (let next: string | undefined = before.id; next !== undefined; next = (await taskExtras(records, user, next))?.afterItemId) {
        if (seen.has(next)) return reply.code(400).send(problem("Those tasks would be waiting for each other."));
        seen.add(next);
      }
    }
    await saveTaskExtras(records, user, item.id, patch);
    return { item: await options.itemView(item, timezone, localKey(nowIso(), timezone)) };
  });

  // Shot and routine log
  async function logFor(user: string, itemId: string) {
    const [extras, logs, rounds] = await Promise.all([
      taskExtras(records, user, itemId), records.list(user, "log", { itemId }), records.list(user, "round", { itemId })
    ]);
    logs.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn));
    const sites = [...new Set(logs.flatMap((log) => log.site ?? []))];
    const weighed = logs.find((log) => log.weight !== undefined);
    return {
      fields: extras?.logFields ?? [],
      logs,
      sites,
      ...(sites[0] ? { lastSite: sites[0] } : {}),
      ...(weighed ? { lastWeight: weighed.weight, weightUnit: weighed.weightUnit } : {}),
      rounds: rounds.filter((round) => round.restoredAt === undefined).sort((a, b) => b.occurredOn.localeCompare(a.occurredOn)).slice(0, 30)
    };
  }

  app.get("/v1/items/:itemId/log", async (request, reply) => {
    const item = await ownItem(request, reply);
    return item ? logFor(userId(request), item.id) : missing;
  });

  app.put("/v1/items/:itemId/log/:day", async (request, reply) => {
    const { day: occurredOn } = z.object({ day }).parse(request.params);
    const { timezone, time, ...fields } = z.object({
      timezone: zone,
      time: clock.optional(),
      site: words(100),
      weight: z.number().positive().max(2_000).nullable().optional(),
      weightUnit: z.enum(["lb", "kg"]).optional(),
      feeling: z.number().int().min(1).max(5).nullable().optional(),
      note: words(5_000)
    }).parse(request.body);
    const item = await ownItem(request, reply);
    if (!item) return missing;
    const user = userId(request);
    const today = localKey(nowIso(), timezone);
    if (occurredOn > today) return reply.code(400).send(problem("That day has not happened yet."));
    const existing = (await records.list(user, "log", { itemId: item.id, occurredOn }, { includeDeleted: true }))[0]
      ?? await records.create(user, "log", {
        itemId: item.id, occurredOn, happenedAt: occurredOn === today ? nowIso() : localKeyToIso(occurredOn, timezone)
      });
    await records.update(user, "log", existing.id, {
      ...fields, deletedAt: null, ...(time ? { happenedAt: localKeyToIso(occurredOn, timezone, time) } : {})
    });
    return logFor(user, item.id);
  });

  app.delete("/v1/items/:itemId/log/:day", async (request, reply) => {
    const { day: occurredOn } = z.object({ day }).parse(request.params);
    const item = await ownItem(request, reply);
    if (!item) return missing;
    const [log] = await records.list(userId(request), "log", { itemId: item.id, occurredOn });
    if (log) await records.update(userId(request), "log", log.id, { deletedAt: nowIso() });
    return logFor(userId(request), item.id);
  });

  app.get("/v1/mobile/reminders", async (request) => {
    const { timezone, since } = z.object({ timezone: zone, since: z.string().datetime().optional() }).parse(request.query);
    return { reminders: await upcomingReminders({ store, records, userId: userId(request), timezone, itemView: options.itemView, ...(since ? { since } : {}) }) };
  });

  // Tags to tap with a phone
  app.get("/v1/items/:itemId/tags", async (request, reply) => {
    const item = await ownItem(request, reply);
    return item ? { tags: await records.list(userId(request), "tag", { itemId: item.id }) } : missing;
  });

  app.post("/v1/items/:itemId/tags", async (request, reply) => {
    const { label } = z.object({ label: z.string().trim().max(100).optional() }).parse(request.body ?? {});
    const item = await ownItem(request, reply);
    if (!item) return missing;
    // The tag carries only this random text, so a stranger's phone learns nothing from it.
    const token = randomBytes(16).toString("base64url");
    return { tag: await records.create(userId(request), "tag", { itemId: item.id, token, ...(label ? { label } : {}) }) };
  });

  app.delete("/v1/tags/:id", async (request, reply) => {
    const gone = await records.update(userId(request), "tag", z.object({ id }).parse(request.params).id, { deletedAt: nowIso() });
    return gone ? { deleted: true } : reply.code(404).send(problem("Tag not found"));
  });

  app.post("/v1/tags/:token/tap", async (request, reply) => {
    const { token } = z.object({ token: z.string().min(1).max(100) }).parse(request.params);
    const { timezone, allowEarly } = z.object({ timezone: zone, allowEarly: z.boolean().default(false) }).parse(request.body ?? {});
    const user = userId(request);
    const [tag] = await records.list(user, "tag", { token });
    const item = tag && await store.getItem(tag.itemId);
    if (!tag || !item || item.deletedAt !== undefined) return reply.code(404).send(problem("This tag is not linked to a task. You can link it again from the task."));
    const today = localKey(nowIso(), timezone);
    const view = await options.itemView(item, timezone, today);
    const answer = { itemId: item.id, title: item.title, date: today, repeats: view.recurrence !== undefined };
    await records.update(user, "tag", tag.id, { lastTappedAt: nowIso() });
    if (item.status === "done" || view.recurrence?.week.days.some((entry) => entry.date === today && entry.status === "completed")) {
      return { ...answer, status: "already" };
    }
    const result: ToolResult = view.recurrence
      ? await tools.execute("recurrence.recordEvent", {
          userId: user, recurrenceRef: item.id, eventType: "completed", occurredAt: localKeyToIso(today, timezone), overrideMinimumInterval: allowEarly
        })
      : await tools.execute("item.complete", { userId: user, itemRef: item.id, completedAt: nowIso() });
    if (result.status === "needs_confirmation") return { ...answer, status: "early" };
    if (result.status !== "applied") return reply.code(400).send(problem("That could not be saved. Please try again."));
    return { ...answer, status: "done" };
  });

  // Is today too full?
  app.get("/v1/day-load", async (request) => {
    const { timezone } = z.object({ timezone: zone }).parse(request.query);
    const user = userId(request);
    const now = new Date();
    const today = localKey(now.toISOString(), timezone);
    const saved = await store.getUserIntegrationSetting(user, "day");
    const hours = daySettings.catch({ start: "09:00", end: "21:00" }).parse(saved?.metadata ?? {});
    const time = localTime(now, timezone);
    const from = time > hours.start ? time : hours.start;
    const [calendars, events, tasks] = await Promise.all([
      store.listGoogleCalendars({ userId: user }),
      store.listGoogleCalendarEvents({
        userId: user, startsBefore: localKeyToIso(addDaysToKey(today, 1), timezone, "00:00"), endsAfter: localKeyToIso(today, timezone, "00:00")
      }),
      options.todaysTasks(user, timezone, today)
    ]);
    const free = from >= hours.end ? 0 : generateTimeBlockSchedule({
      dateKey: today, items: [], events, calendars,
      rule: {
        ...normalizeTimeBlockRule({ timezone, bufferBeforeMinutes: 0, bufferAfterMinutes: 0 }),
        availability: { [String((weekdayKeys.indexOf(weekdayOfKey(today)) + 1) % 7)]: [{ start: from, end: hours.end }] }
      }
    }).availableMinutes;
    const open = tasks.filter((task) => task.status !== "waiting" && task.status !== "done" &&
      !task.recurrence?.week.days.some((entry) => entry.date === today && entry.status === "completed"));
    // Without an estimate, a routine is usually short and a one-time task is not.
    const minutes = (task: TaskView) => task.estimateMinutes ?? (task.recurrence ? 10 : 30);
    const rank: Record<string, number> = { low: 0, normal: 1 };
    return {
      hours,
      taskMinutes: open.reduce((total, task) => total + minutes(task), 0),
      freeMinutes: free,
      guessed: open.filter((task) => task.estimateMinutes === undefined).length,
      tasks: open.length,
      movable: open.filter((task) => !task.recurrence && !task.starred && task.priority in rank)
        .sort((a, b) => rank[a.priority]! - rank[b.priority]! || minutes(b) - minutes(a)).slice(0, 5)
        .map((task) => ({ id: task.id, title: task.title, minutes: minutes(task), ...(task.dueAt ? { dueAt: task.dueAt } : {}) }))
    };
  });

  app.put("/v1/day-load", async (request, reply) => {
    const hours = daySettings.parse(request.body);
    if (hours.end <= hours.start) return reply.code(400).send(problem("The day has to end after it starts."));
    await store.upsertUserIntegrationSetting({ userId: userId(request), integrationId: "day", enabled: true, metadata: hours });
    return { hours };
  });

  // Speak a list
  app.get("/v1/capture", async () => ({ speech: options.transcriber !== undefined }));

  app.post("/v1/capture/split", async (request) => {
    const { text, timezone } = z.object({ text: z.string().trim().min(1).max(10_000), timezone: zone }).parse(request.body);
    const user = userId(request);
    return splitCapture(await options.ai(user), user, text, localKey(nowIso(), timezone));
  });

  app.post("/v1/capture/save", async (request, reply) => {
    const { drafts, timezone } = z.object({ drafts: z.array(draftSchema).min(1).max(40), timezone: zone }).parse(request.body);
    const user = userId(request);
    const saved: Array<{ kind: "task" | "shopping"; id: string }> = [];
    const failed: string[] = [];
    for (const draft of drafts) {
      const result = draft.kind === "shopping"
        ? await tools.execute("shopping.addItems", { userId: user, items: [{ name: draft.title, ...(draft.quantity ? { quantity: draft.quantity } : {}) }] })
        : await tools.execute("item.create", {
            userId: user, title: draft.title, kind: "task", timezone, ...(draft.dueOn ? { dueAt: localKeyToIso(draft.dueOn, timezone) } : {})
          });
      const data = result.data as { item?: { id: string }; items?: Array<{ id: string }> } | undefined;
      const savedId = data?.item?.id ?? data?.items?.[0]?.id;
      if (result.status === "applied" && savedId) saved.push({ kind: draft.kind, id: savedId });
      else failed.push(draft.title);
    }
    if (saved.length === 0) reply.code(400);
    return { saved, failed };
  });

  void app.register(async (speech) => {
    speech.addContentTypeParser(/^(audio|video)\//, { parseAs: "buffer", bodyLimit: 15_000_000 }, (_request, body, done) => { done(null, body); });
    speech.post("/v1/capture/transcribe", { bodyLimit: 15_000_000 }, async (request, reply) => {
      if (!options.transcriber) return reply.code(503).send(problem("Speech is not set up on the server yet. You can type or paste the list."));
      if (!Buffer.isBuffer(request.body)) return reply.code(400).send(problem("No recording was sent."));
      try {
        return { text: await transcribeRecording(request.body, options.transcriber, AbortSignal.timeout(110_000)) };
      } catch (error) {
        request.log.warn({ err: error }, "Recording could not be turned into text");
        return reply.code(422).send(problem("That recording could not be turned into text. Try again, or type the list."));
      }
    });
  });
}
