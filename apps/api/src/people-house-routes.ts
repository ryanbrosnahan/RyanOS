import {
  addDaysToKey,
  calculateRecurrenceState,
  daysBetweenKeys,
  localKey,
  ruleFromPolicy,
  scheduleHistory,
  type Person,
  type PersonalKind,
  type PersonalRecords,
  type RyanStore
} from "@ryanos/core";
import { nowIso } from "@ryanos/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";

const zone = z.string().default("America/Chicago");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => Number.isFinite(Date.parse(value)), "Invalid date");
/** Empty boxes in a form mean "nothing here". */
const words = (max: number) => z.string().trim().max(max).transform((value) => value || null).nullable().optional();
const daysInMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const personFields = z.object({
  name: z.string().trim().min(1).max(200),
  relation: words(200),
  birthMonth: z.number().int().min(1).max(12).nullable().optional(),
  birthDay: z.number().int().min(1).max(31).nullable().optional(),
  birthYear: z.number().int().min(1850).max(2200).nullable().optional(),
  contact: words(300),
  notes: words(10_000),
  keepInTouchDays: z.number().int().min(1).max(3650).nullable().optional()
});
const birthdayFits = (person: { birthMonth?: number | null | undefined; birthDay?: number | null | undefined }) =>
  !person.birthMonth === !person.birthDay && (!person.birthMonth || person.birthDay! <= daysInMonth[person.birthMonth - 1]!);
const entryFields = z.object({
  kind: z.enum(["contact", "gift", "note"]),
  body: z.string().trim().max(5_000).default(""),
  occurredOn: day.optional(),
  timezone: zone
});
const thingFields = z.object({
  name: z.string().trim().min(1).max(200),
  room: words(200),
  model: words(200),
  serial: words(200),
  boughtOn: day.nullable().optional(),
  warrantyUntil: day.nullable().optional(),
  notes: words(10_000),
  parts: z.array(z.object({
    name: z.string().trim().min(1).max(200),
    size: z.string().trim().max(200).optional()
  }).transform(({ name, size }) => ({ name, ...(size ? { size } : {}) }))).max(30).optional(),
  links: z.array(z.object({ label: z.string().trim().max(200).default(""), url: z.string().url().max(2_000).regex(/^https?:\/\//i, "Links must start with http or https.") }))
    .max(30).optional()
});
const workFields = z.object({
  what: z.string().trim().min(1).max(1_000), doneOn: day, who: words(200), cost: z.number().min(0).max(100_000_000).nullable().optional()
});

/** The next time a birthday comes round. Feb 29 is marked on Feb 28 in ordinary years. */
export function nextBirthday(person: Pick<Person, "birthMonth" | "birthDay" | "birthYear">, today: string) {
  const { birthMonth, birthDay, birthYear } = person;
  if (!birthMonth || !birthDay) return undefined;
  const inYear = (year: number) => {
    const last = new Date(Date.UTC(year, birthMonth, 0)).getUTCDate();
    return `${year}-${String(birthMonth).padStart(2, "0")}-${String(Math.min(birthDay, last)).padStart(2, "0")}`;
  };
  const year = Number(today.slice(0, 4));
  const on = inYear(year) >= today ? inYear(year) : inYear(year + 1);
  return { on, inDays: daysBetweenKeys(today, on), ...(birthYear ? { turning: Number(on.slice(0, 4)) - birthYear } : {}) };
}

export function registerPeopleAndHouseRoutes(app: FastifyInstance, options: {
  store: RyanStore; records: PersonalRecords; userId: (request: FastifyRequest) => string;
}) {
  const { store, records, userId } = options;
  const idOf = (request: FastifyRequest) => z.object({ id: z.string().min(1) }).parse(request.params).id;
  const problem = (message: string) => ({ error: message });

  /** Tasks tied to a person or a thing, with when they were last done. */
  async function linkedTasks(user: string, key: "personId" | "thingId", today: string, timezone: string) {
    const linked = new Map<string, Array<{ id: string; title: string; status: string; repeats: boolean; doneOn: string[]; dueOn?: string }>>();
    for (const extras of await records.list(user, "extras")) {
      const owner = extras[key];
      const item = owner === undefined ? undefined : await store.getItem(extras.itemId);
      if (!owner || !item || item.deletedAt !== undefined || item.status === "cancelled") continue;
      const policy = await store.findRecurrencePolicyForItem(item.id);
      const events = policy ? await store.listRecurrenceEvents(policy.id) : [];
      const due = item.dueAt ?? (policy && calculateRecurrenceState(policy, events).nextDueAt);
      const doneOn = policy
        ? scheduleHistory(events, ruleFromPolicy(policy)?.timezone ?? timezone).completions.filter((key) => key <= today).slice(-10).reverse()
        : item.completedAt ? [localKey(item.completedAt, timezone)] : [];
      linked.set(owner, [...(linked.get(owner) ?? []), {
        id: item.id, title: item.title, status: item.status, repeats: policy !== undefined, doneOn,
        ...(due && item.status !== "done" ? { dueOn: localKey(due, timezone) } : {})
      }]);
    }
    return linked;
  }

  app.get("/v1/people", async (request) => {
    const { timezone } = z.object({ timezone: zone }).parse(request.query);
    const user = userId(request);
    const today = localKey(nowIso(), timezone);
    const [people, entries, tasks] = await Promise.all([
      records.list(user, "person"), records.list(user, "personEntry"), linkedTasks(user, "personId", today, timezone)
    ]);
    return {
      today,
      people: people.map((person) => {
        const own = entries.filter((entry) => entry.personId === person.id)
          .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt));
        const last = own.find((entry) => entry.kind === "contact");
        // Someone added today is not already overdue for a call.
        const since = last?.occurredOn ?? localKey(person.createdAt, timezone);
        const birthday = nextBirthday(person, today);
        return {
          ...person,
          entries: own,
          tasks: tasks.get(person.id) ?? [],
          ...(birthday ? { birthday } : {}),
          ...(last ? { lastContact: { on: last.occurredOn, body: last.body } } : {}),
          ...(person.keepInTouchDays ? { helloDueOn: addDaysToKey(since, person.keepInTouchDays) } : {})
        };
      }).sort((a, b) => a.name.localeCompare(b.name))
    };
  });

  app.post("/v1/people", async (request, reply) => {
    const body = personFields.parse(request.body);
    if (!birthdayFits(body)) return reply.code(400).send(problem("That birthday is not a real date."));
    return { person: await records.create(userId(request), "person", body as Omit<Person, "id">) };
  });

  app.patch("/v1/people/:id", async (request, reply) => {
    const patch = personFields.partial().parse(request.body);
    const user = userId(request);
    const [current] = await records.list(user, "person", { id: idOf(request) });
    if (!current) return reply.code(404).send(problem("Person not found"));
    if (!birthdayFits({ ...current, ...patch })) return reply.code(400).send(problem("That birthday is not a real date."));
    return { person: await records.update(user, "person", current.id, patch) };
  });

  app.post("/v1/people/:id/entries", async (request, reply) => {
    const { timezone, ...body } = entryFields.parse(request.body);
    const user = userId(request);
    const [person] = await records.list(user, "person", { id: idOf(request) });
    if (!person) return reply.code(404).send(problem("Person not found"));
    if (body.kind !== "contact" && !body.body) return reply.code(400).send(problem("Write something first."));
    return {
      entry: await records.create(user, "personEntry", {
        personId: person.id, kind: body.kind, body: body.body, occurredOn: body.occurredOn ?? localKey(nowIso(), timezone)
      })
    };
  });

  app.patch("/v1/people/entries/:id", async (request, reply) => {
    const patch = z.object({ body: z.string().trim().max(5_000), occurredOn: day, givenOn: day.nullable() }).partial().parse(request.body);
    const entry = await records.update(userId(request), "personEntry", idOf(request), patch);
    return entry ? { entry } : reply.code(404).send(problem("Entry not found"));
  });

  app.get("/v1/house", async (request) => {
    const { timezone } = z.object({ timezone: zone }).parse(request.query);
    const user = userId(request);
    const today = localKey(nowIso(), timezone);
    const [things, work, tasks] = await Promise.all([
      records.list(user, "thing"), records.list(user, "work"), linkedTasks(user, "thingId", today, timezone)
    ]);
    return {
      today,
      things: things.map((thing) => ({
        ...thing,
        work: work.filter((entry) => entry.thingId === thing.id).sort((a, b) => b.doneOn.localeCompare(a.doneOn)),
        tasks: tasks.get(thing.id) ?? []
      })).sort((a, b) => a.name.localeCompare(b.name))
    };
  });

  app.post("/v1/house", async (request) => {
    const body = thingFields.parse(request.body);
    return { thing: await records.create(userId(request), "thing", { ...body, parts: body.parts ?? [], links: body.links ?? [] } as never) };
  });

  app.patch("/v1/house/:id", async (request, reply) => {
    const thing = await records.update(userId(request), "thing", idOf(request), thingFields.partial().parse(request.body));
    return thing ? { thing } : reply.code(404).send(problem("Not found in the house file"));
  });

  app.post("/v1/house/:id/work", async (request, reply) => {
    const body = workFields.parse(request.body);
    const user = userId(request);
    const [thing] = await records.list(user, "thing", { id: idOf(request) });
    if (!thing) return reply.code(404).send(problem("Not found in the house file"));
    return { work: await records.create(user, "work", { thingId: thing.id, ...body } as never) };
  });

  // Deleting only marks a record, so every one of these can be undone.
  const removable: Array<[string, PersonalKind]> = [
    ["/v1/people/:id", "person"], ["/v1/people/entries/:id", "personEntry"], ["/v1/house/:id", "thing"], ["/v1/house/work/:id", "work"]
  ];
  for (const [path, kind] of removable) {
    app.delete(path, async (request, reply) => {
      const gone = await records.update(userId(request), kind, idOf(request), { deletedAt: nowIso() });
      return gone ? { deleted: true } : reply.code(404).send(problem("Not found"));
    });
  }
}
