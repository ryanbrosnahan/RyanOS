import {
  describeRule,
  legacyRuleFromPolicy,
  localKey,
  previewSchedule,
  ruleFromPolicy,
  scheduleHistory,
  scheduleRuleSchema,
  type Item,
  type ItemPatch,
  type RyanStore
} from "@ryanos/core";
import type { ToolRegistry } from "@ryanos/ai";
import { nowIso, type JsonObject } from "@ryanos/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

const timezoneSchema = z.string().default("America/Chicago");
const itemParams = z.object({ itemId: z.string().min(1) });
const isoSchema = z.string().refine((value) => Number.isFinite(Date.parse(value)), "Invalid date");
const patchSchema = z.object({
  timezone: timezoneSchema,
  title: z.string().trim().min(1).max(500).optional(),
  body: z.string().max(20_000).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  status: z.enum(["open", "active", "waiting", "cancelled"]).optional(),
  dueAt: isoSchema.nullable().optional(),
  areaId: z.string().min(1).nullable().optional(),
  projectId: z.string().min(1).nullable().optional(),
  estimateMinutes: z.number().int().positive().max(100_000).optional()
});

/** Editing a task by hand, and the repeating rules attached to it. */
export function registerScheduleRoutes(app: FastifyInstance, options: {
  store: RyanStore;
  tools: ToolRegistry;
  userId: (request: FastifyRequest) => string;
  itemView: (item: Item, timezone: string, dateKey: string) => Promise<unknown>;
}) {
  const { store, tools } = options;

  async function ownItem(request: FastifyRequest, reply: FastifyReply): Promise<Item | undefined> {
    const { itemId } = itemParams.parse(request.params);
    const match = (await store.searchItems(options.userId(request), itemId, 1))[0];
    if (match?.record.id === itemId) return match.record;
    reply.code(404);
    return undefined;
  }
  const view = async (itemId: string, timezone: string) => {
    const item = await store.getItem(itemId);
    return item && options.itemView(item, timezone, localKey(nowIso(), timezone));
  };

  app.patch("/v1/items/:itemId", async (request, reply) => {
    const { timezone, ...changes } = patchSchema.parse(request.body);
    const item = await ownItem(request, reply);
    if (!item) return { error: "Task not found" };
    const userId = options.userId(request);
    if (changes.areaId && !(await store.listAreas(userId)).some((area) => area.id === changes.areaId)) {
      reply.code(400);
      return { error: "That area does not exist." };
    }
    if (changes.projectId && !(await store.listProjects({ userId, limit: 200 })).some((project) => project.id === changes.projectId)) {
      reply.code(400);
      return { error: "That project does not exist." };
    }
    const entries = Object.entries(changes).filter(([, value]) => value !== undefined);
    if (entries.length === 0) return { item: await view(item.id, timezone) };
    const patch = Object.fromEntries(entries) as ItemPatch;
    if (changes.status === "cancelled") Object.assign(patch, { cancelledAt: nowIso(), starredAt: null });
    else if (changes.status !== undefined) Object.assign(patch, { cancelledAt: null, completedAt: null });
    if (changes.dueAt !== undefined) patch.metadata = { ...item.metadata, defaultDueAt: false };
    await store.updateItem(item.id, patch);
    // Keep what each field said before, so an edit can always be traced back.
    const previous = Object.fromEntries(entries.map(([key]) => [key, item[key as keyof Item] ?? null])) as JsonObject;
    await store.addItemEvent({
      userId,
      itemId: item.id,
      eventType: changes.status === "cancelled" ? "cancelled" : "updated",
      occurredAt: nowIso(),
      payload: { source: "web", changes: Object.fromEntries(entries) as JsonObject, previous }
    });
    return { item: await view(item.id, timezone) };
  });

  app.get("/v1/items/:itemId/schedule", async (request, reply) => {
    const { timezone } = z.object({ timezone: timezoneSchema }).parse(request.query);
    const item = await ownItem(request, reply);
    if (!item) return { error: "Task not found" };
    const policy = await store.findRecurrencePolicyForItem(item.id);
    if (!policy) return { repeats: false };
    const saved = ruleFromPolicy(policy);
    // Schedules set up through chat have no rule yet; offer the nearest one as a starting point.
    const rule = saved ?? scheduleRuleSchema.parse(legacyRuleFromPolicy(policy, timezone));
    const history = scheduleHistory(await store.listRecurrenceEvents(policy.id), rule.timezone);
    return {
      repeats: true,
      converted: saved === undefined,
      rule,
      summary: describeRule(rule),
      next: previewSchedule(rule, history, localKey(nowIso(), rule.timezone)),
      history: { completions: history.completions.slice(-60) }
    };
  });

  app.post("/v1/schedule/preview", async (request, reply) => {
    const body = z.object({ rule: z.unknown(), itemId: z.string().optional() }).parse(request.body);
    const parsed = scheduleRuleSchema.safeParse(body.rule);
    if (!parsed.success) {
      reply.code(400);
      return { error: parsed.error.issues[0]?.message ?? "That schedule is not valid." };
    }
    let history = { completions: [] as string[], skips: [] as string[] };
    if (body.itemId !== undefined) {
      const match = (await store.searchItems(options.userId(request), body.itemId, 1))[0];
      const policy = match?.record.id === body.itemId ? await store.findRecurrencePolicyForItem(body.itemId) : undefined;
      if (policy) history = scheduleHistory(await store.listRecurrenceEvents(policy.id), parsed.data.timezone);
    }
    return {
      summary: describeRule(parsed.data),
      next: previewSchedule(parsed.data, history, localKey(nowIso(), parsed.data.timezone))
    };
  });

  app.put("/v1/items/:itemId/schedule", async (request, reply) => {
    const body = z.object({ rule: z.unknown(), timezone: timezoneSchema }).parse(request.body);
    const parsed = scheduleRuleSchema.safeParse(body.rule);
    if (!parsed.success) {
      reply.code(400);
      return { error: parsed.error.issues[0]?.message ?? "That schedule is not valid." };
    }
    const item = await ownItem(request, reply);
    if (!item) return { error: "Task not found" };
    const result = await tools.execute("recurrence.setRule", {
      userId: options.userId(request), itemRef: item.id, rule: parsed.data
    });
    if (result.status !== "applied") reply.code(400);
    return { result, item: await view(item.id, body.timezone) };
  });

  app.delete("/v1/items/:itemId/schedule", async (request, reply) => {
    const { timezone } = z.object({ timezone: timezoneSchema }).parse(request.query);
    const item = await ownItem(request, reply);
    if (!item) return { error: "Task not found" };
    const result = await tools.execute("recurrence.stop", { userId: options.userId(request), itemRef: item.id });
    if (result.status !== "applied") reply.code(400);
    return { result, item: await view(item.id, timezone) };
  });
}
