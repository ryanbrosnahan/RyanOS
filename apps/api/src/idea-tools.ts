import { toolEnvelopeSchema, type ToolRegistry } from "@ryanos/ai";
import { localKey, localKeyToIso, type Item, type PersonalRecords, type RyanStore } from "@ryanos/core";
import { nowIso } from "@ryanos/shared";
import { z } from "zod";
import { saveTaskExtras } from "./task-extras.js";

const userId = z.string().min(1).default("local-owner");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const zone = "America/Chicago";

/** Lets chat use the people list, the routine log and "waiting on". */
export function registerIdeaTools(options: { tools: ToolRegistry; store: RyanStore; records: PersonalRecords }): void {
  const { tools, store, records } = options;
  const metadata = (descriptionForModel: string) => ({
    sideEffect: "state_write" as const, confirmation: "low_confidence" as const, retrySafety: "unsafe" as const, descriptionForModel
  });
  async function findTask(user: string, ref: string): Promise<Item | undefined> {
    const best = (await store.searchItems(user, ref, 1))[0];
    return best && best.confidence >= 0.75 ? best.record : undefined;
  }
  const which = (ref: string) => ({ status: "needs_clarification" as const, clarificationPrompt: `Which task did you mean by "${ref}"?` });

  tools.register({
    name: "person.note",
    description: "Record a call or visit with someone, a gift idea for them, or a note about them.",
    metadata: metadata("Use for \"I called Sam\", \"gift idea for Mom: a kettle\" or \"Sam likes jazz\". Use kind `contact` for calls, visits and messages that already happened. Adds the person if they are not in the list."),
    inputSchema: toolEnvelopeSchema.extend({
      userId, name: z.string().trim().min(1).max(200), kind: z.enum(["contact", "gift", "note"]), body: z.string().trim().max(5_000).default(""), occurredOn: day.optional()
    }),
    handler: async (input) => {
      const wanted = input.name.toLowerCase();
      const people = await records.list(input.userId, "person");
      const exact = people.filter((person) => person.name.toLowerCase() === wanted);
      const matches = exact.length ? exact : people.filter((person) => person.name.toLowerCase().split(/\s+/)[0] === wanted);
      if (matches.length > 1) {
        return { status: "needs_clarification", clarificationPrompt: `Which ${input.name}: ${matches.map((person) => person.name).join(", ")}?` };
      }
      const person = matches[0] ?? await records.create(input.userId, "person", { name: input.name });
      const entry = await records.create(input.userId, "personEntry", {
        personId: person.id, kind: input.kind, body: input.body, occurredOn: input.occurredOn ?? localKey(nowIso(), input.timezone ?? zone)
      });
      const saved = { contact: `Noted that you were in touch with ${person.name}.`, gift: `Saved a gift idea for ${person.name}.`, note: `Saved a note about ${person.name}.` };
      return { status: "applied", data: { person, entry }, messageForUser: saved[input.kind] };
    }
  });

  tools.register({
    name: "routine.log",
    description: "Save details for a routine on a day: the real time, injection site, weight, how it felt, or a note.",
    metadata: metadata("Use after or together with recurrence.recordEvent when the user gives details such as time, site or weight. This only stores what they say; never suggest a dose or give medical advice."),
    inputSchema: toolEnvelopeSchema.extend({
      userId, itemRef: z.string().min(1), occurredOn: day.optional(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
      site: z.string().trim().min(1).max(100).optional(), weight: z.number().positive().max(2_000).optional(), weightUnit: z.enum(["lb", "kg"]).optional(),
      feeling: z.number().int().min(1).max(5).optional(), note: z.string().trim().min(1).max(5_000).optional()
    }),
    handler: async (input) => {
      const item = await findTask(input.userId, input.itemRef);
      if (!item) return which(input.itemRef);
      const timezone = input.timezone ?? zone;
      const today = localKey(nowIso(), timezone);
      const occurredOn = input.occurredOn ?? today;
      if (occurredOn > today) return { status: "rejected", messageForUser: "That day has not happened yet." };
      const log = (await records.list(input.userId, "log", { itemId: item.id, occurredOn }, { includeDeleted: true }))[0]
        ?? await records.create(input.userId, "log", { itemId: item.id, occurredOn, happenedAt: occurredOn === today ? nowIso() : localKeyToIso(occurredOn, timezone) });
      const saved = await records.update(input.userId, "log", log.id, {
        site: input.site, weight: input.weight, weightUnit: input.weightUnit, feeling: input.feeling, note: input.note, deletedAt: null,
        ...(input.time ? { happenedAt: localKeyToIso(occurredOn, timezone, input.time) } : {})
      });
      return { status: "applied", data: { log: saved }, messageForUser: `Saved the details for "${item.title}".` };
    }
  });

  tools.register({
    name: "item.waitOn",
    description: "Mark a task as waiting on someone, with an optional day to chase them.",
    metadata: metadata("Use for \"I'm waiting on Sam for the quote, remind me Friday\"."),
    inputSchema: toolEnvelopeSchema.extend({ userId, itemRef: z.string().min(1), waitingFor: z.string().trim().min(1).max(200), followUpOn: day.optional() }),
    handler: async (input) => {
      const item = await findTask(input.userId, input.itemRef);
      if (!item) return which(input.itemRef);
      await store.updateItem(item.id, { status: "waiting", completedAt: null });
      const occurredAt = nowIso();
      await store.addItemEvent({ userId: input.userId, itemId: item.id, eventType: "updated", occurredAt, payload: { source: "chat", changes: { status: "waiting" }, previous: { status: item.status } } });
      await saveTaskExtras(records, input.userId, item.id, { waitingFor: input.waitingFor, followUpOn: input.followUpOn ?? null });
      return { status: "applied", data: { itemId: item.id }, messageForUser: `"${item.title}" is waiting on ${input.waitingFor}.` };
    }
  });
}
