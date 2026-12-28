import { addDaysToKey, InMemoryPersonalRecords, InMemoryRyanStore, localKey } from "@ryanos/core";
import { NoopAiProvider, type AiProvider } from "@ryanos/ai";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { splitByRules, splitCapture } from "../src/capture.js";
import { nextBirthday } from "../src/people-house-routes.js";
import { upcomingReminders } from "../src/task-extras.js";

const zone = "America/Chicago";
const user = "local-owner";
const apps: Array<ReturnType<typeof buildApp>> = [];
function setup(options: Parameters<typeof buildApp>[0] = {}) {
  const store = new InMemoryRyanStore();
  const records = new InMemoryPersonalRecords();
  const app = buildApp({ store, records, authMode: "dev-local", ...options });
  apps.push(app);
  const call = async (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) => {
    const response = await app.inject({ method, url, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: response.json() };
  };
  const task = (title: string, extra: object = {}) => store.createItem({ userId: user, kind: "task", title, ...extra });
  const routine = async (title: string, rule: object = { basis: "completion", every: { count: 7, unit: "day" }, minGapDays: 7 }) => {
    const item = await task(title);
    await call("PUT", `/v1/items/${item.id}/schedule`, { rule: { startDate: today(-30), timezone: zone, ...rule } });
    return item;
  };
  const mark = (id: string, day: string, completed = true) =>
    call("POST", `/v1/items/${id}/recurrence-days/${day}`, { completed, timezone: zone, referenceDate: today() });
  return { app, store, records, call, task, routine, mark };
}
const today = (offset = 0) => addDaysToKey(localKey(new Date().toISOString(), zone), offset);
afterEach(async () => { await Promise.all(apps.splice(0).map((app) => app.close())); });

describe("routine log", () => {
  it("records the real time by itself and keeps what is added later", async () => {
    const { call, routine, mark } = setup();
    const shot = await routine("Weekly shot");
    await call("PUT", `/v1/items/${shot.id}/extras`, { logFields: ["site", "weight", "feeling"] });
    const before = Date.now();
    await mark(shot.id, today());
    const { body } = await call("GET", `/v1/items/${shot.id}/log`);
    expect(Math.abs(Date.parse(body.logs[0].happenedAt) - before)).toBeLessThan(5_000);

    const saved = await call("PUT", `/v1/items/${shot.id}/log/${today()}`, { site: "Left thigh", weight: 200.5, weightUnit: "lb", feeling: 4, time: "00:01" });
    expect(saved.body).toMatchObject({ lastSite: "Left thigh", lastWeight: 200.5, logs: [{ feeling: 4 }] });
    expect(saved.body.logs).toHaveLength(1);
    expect((await call("PUT", `/v1/items/${shot.id}/log/${today(1)}`, { site: "Left thigh" })).status).toBe(400);
  });

  it("hides the entry when the dose is undone and brings it back when it is redone", async () => {
    const { call, routine, mark } = setup();
    const shot = await routine("Weekly shot");
    await mark(shot.id, today(-1));
    await call("PUT", `/v1/items/${shot.id}/log/${today(-1)}`, { site: "Left arm" });
    await mark(shot.id, today(-1), false);
    expect((await call("GET", `/v1/items/${shot.id}/log`)).body.logs).toEqual([]);
    await mark(shot.id, today(-1));
    expect((await call("GET", `/v1/items/${shot.id}/log`)).body.logs).toMatchObject([{ site: "Left arm" }]);
  });
});

describe("checklists that reset", () => {
  const withSteps = async (kit: ReturnType<typeof setup>) => {
    const item = await kit.routine("Clean the kitchen");
    const [first] = await Promise.all(["Counters", "Floor"].map((title) => kit.store.createItemChecklistItem({ userId: user, itemId: item.id, title })));
    await kit.store.updateItemChecklistItem(first!.id, { checkedAt: new Date().toISOString() });
    const ticked = async () => (await kit.store.listItemChecklistItems({ userId: user, itemId: item.id })).filter((step) => step.checkedAt).length;
    return { item, ticked };
  };

  it("clears the steps, keeps the round, and undoes both", async () => {
    const kit = setup();
    const { item, ticked } = await withSteps(kit);
    await kit.mark(item.id, today());
    expect(await ticked()).toBe(0);
    expect((await kit.call("GET", `/v1/items/${item.id}/log`)).body.rounds).toMatchObject([{ occurredOn: today(), steps: [{ title: "Counters", checkedAt: expect.any(String) }, { title: "Floor" }] }]);
    await kit.mark(item.id, today(), false);
    expect(await ticked()).toBe(1);
    expect((await kit.call("GET", `/v1/items/${item.id}/log`)).body.rounds).toEqual([]);
  });

  it("also resets when the task is finished from chat", async () => {
    const kit = setup();
    const { item, ticked } = await withSteps(kit);
    await kit.call("POST", "/v1/tools/item.complete/invoke", { input: { itemRef: item.id } });
    expect(await ticked()).toBe(0);
  });

  it("leaves the steps alone for an older day, when switched off, and on one-time tasks", async () => {
    const kit = setup();
    const { item, ticked } = await withSteps(kit);
    await kit.call("PUT", `/v1/items/${item.id}/extras`, { keepSteps: true });
    await kit.mark(item.id, today(-10));
    expect(await ticked()).toBe(1);
    await kit.mark(item.id, today());
    expect(await ticked()).toBe(1);
    await kit.call("PUT", `/v1/items/${item.id}/extras`, { keepSteps: false });
    await kit.mark(item.id, today(-20));
    expect(await ticked()).toBe(1);

    const once = await kit.task("Pack");
    const step = await kit.store.createItemChecklistItem({ userId: user, itemId: once.id, title: "Socks" });
    await kit.store.updateItemChecklistItem(step.id, { checkedAt: new Date().toISOString() });
    await kit.call("POST", `/v1/items/${once.id}/complete`, { completed: true });
    expect((await kit.store.getItemChecklistItem(step.id))?.checkedAt).toBeDefined();
  });
});

describe("waiting on, and what comes next", () => {
  it("hides the later step until the earlier one is finished", async () => {
    const { call, task } = setup();
    const first = await task("Get the quote");
    const second = await task("Book the plumber");
    expect((await call("PUT", `/v1/items/${second.id}/extras`, { afterItemId: first.id })).body.item.blockedBy).toEqual({ id: first.id, title: "Get the quote" });
    const shown = async () => (await call("GET", "/v1/items")).body.items.map((item: { title: string }) => item.title);
    expect(await shown()).toEqual(["Get the quote"]);
    expect((await call("GET", "/v1/mobile/widget-items")).body.items).toHaveLength(1);
    expect((await call("PUT", `/v1/items/${first.id}/extras`, { afterItemId: second.id })).status).toBe(400);
    await call("POST", `/v1/items/${first.id}/complete`, { completed: true });
    expect(await shown()).toEqual(["Book the plumber"]);
  });

  it("releases the later step when the earlier one is deleted", async () => {
    const { call, task } = setup();
    const first = await task("Get the quote");
    const second = await task("Book the plumber");
    await call("PUT", `/v1/items/${second.id}/extras`, { afterItemId: first.id });
    await call("DELETE", `/v1/items/${first.id}`, {});
    expect((await call("GET", "/v1/items")).body.items).toMatchObject([{ title: "Book the plumber" }]);
  });

  it("will not wait for a repeating task", async () => {
    const { call, task, routine } = setup();
    expect((await call("PUT", `/v1/items/${(await task("Next")).id}/extras`, { afterItemId: (await routine("Gym")).id })).status).toBe(400);
  });

  it("brings a waiting task up on the day to chase it", async () => {
    const { call, task } = setup();
    const item = await task("Roof quote", { dueAt: new Date(Date.now() - 3 * 86_400_000).toISOString() });
    await call("PATCH", `/v1/items/${item.id}`, { status: "waiting" });
    const due = async () => (await call("GET", "/v1/daily-plan")).body.dueItems.length;
    await call("PUT", `/v1/items/${item.id}/extras`, { waitingFor: "Sam", followUpOn: today(2) });
    expect(await due()).toBe(0);
    await call("PUT", `/v1/items/${item.id}/extras`, { followUpOn: today() });
    expect(await due()).toBe(1);
  });
});

describe("phone reminders", () => {
  it("covers the due day and the next two, and stops once it is done", async () => {
    const { call, routine, mark, store, records } = setup();
    const shot = await routine("Weekly shot");
    await mark(shot.id, today(-7));
    await call("PUT", `/v1/items/${shot.id}/extras`, { remindAt: "19:30" });
    const itemView = async (item: { id: string }) => (await call("GET", `/v1/items/${item.id}/details`)).body.item;
    const at = (clock: string, since?: string) => upcomingReminders({ store, records, userId: user, timezone: zone, itemView, now: clock, ...(since ? { since } : {}) });
    const noon = new Date(`${today()}T18:00:00.000Z`).toISOString();
    expect((await at(noon)).map((entry) => entry.date)).toEqual([today(), today(1), today(2)]);
    const late = new Date(`${today(1)}T03:00:00.000Z`).toISOString();
    expect((await at(late)).map((entry) => entry.date)).toEqual([today(1), today(2)]);
    // A phone about to show today's asks again from just before, and hears that it is still open.
    const before = new Date(`${today()}T18:00:00.000Z`).toISOString();
    expect((await at(late, before)).map((entry) => entry.date)).toContain(today());
    await mark(shot.id, today());
    expect((await at(late, before)).map((entry) => entry.date)).not.toContain(today());
    expect((await at(noon)).every((entry) => entry.date >= today(7))).toBe(true);
  });
});

describe("tags", () => {
  it("marks the task done once, and asks when it is too soon", async () => {
    const { call, routine, mark, task } = setup();
    const pills = await routine("Weekly shot");
    const { body: { tag } } = await call("POST", `/v1/items/${pills.id}/tags`, { label: "Fridge" });
    const tap = (body: object = {}) => call("POST", `/v1/tags/${tag.token}/tap`, body);
    await mark(pills.id, today(-3));
    expect((await tap()).body.status).toBe("early");
    expect((await tap({ allowEarly: true })).body).toMatchObject({ status: "done", title: "Weekly shot", repeats: true });
    expect((await tap()).body.status).toBe("already");
    await call("DELETE", `/v1/tags/${tag.id}`);
    expect((await tap()).status).toBe(404);

    const once = await task("Change the filter");
    const second = (await call("POST", `/v1/items/${once.id}/tags`, {})).body.tag;
    expect((await call("POST", `/v1/tags/${second.token}/tap`, {})).body.status).toBe("done");
    expect((await call("POST", `/v1/tags/${second.token}/tap`, {})).body.status).toBe("already");
  });
});

describe("is today too full", () => {
  it("adds up today's tasks and offers only the ones that can move", async () => {
    const { call, task, routine } = setup();
    const due = new Date().toISOString();
    await task("Taxes", { dueAt: due, estimateMinutes: 240, priority: "high" });
    await task("Sort photos", { dueAt: due, estimateMinutes: 90, priority: "low" });
    await task("Call the bank", { dueAt: due });
    await task("Someday", { dueAt: new Date(Date.now() + 9 * 86_400_000).toISOString(), estimateMinutes: 500 });
    await routine("Stretch", { basis: "calendar", every: { count: 1, unit: "day" } });
    await call("PUT", "/v1/day-load", { start: "00:00", end: "23:59" });
    const { body } = await call("GET", "/v1/day-load");
    expect(body).toMatchObject({ taskMinutes: 240 + 90 + 30 + 10, guessed: 2, tasks: 4 });
    expect(body.movable.map((entry: { title: string }) => entry.title)).toEqual(["Sort photos", "Call the bank"]);
    expect((await call("PUT", "/v1/day-load", { start: "10:00", end: "09:00" })).status).toBe(400);
  });
});

describe("people", () => {
  it("knows the next birthday, also for February 29", () => {
    expect(nextBirthday({ birthMonth: 1, birthDay: 3, birthYear: 1990 }, "2026-12-27")).toEqual({ on: "2027-01-03", inDays: 7, turning: 37 });
    expect(nextBirthday({ birthMonth: 2, birthDay: 29 }, "2027-01-01")?.on).toBe("2027-02-28");
    expect(nextBirthday({ birthMonth: 12, birthDay: 27 }, "2026-12-27")?.inDays).toBe(0);
  });

  it("keeps calls, gifts and birthdays, and can undo a delete", async () => {
    const { call } = setup();
    expect((await call("POST", "/v1/people", { name: "Sam", birthMonth: 2, birthDay: 30 })).status).toBe(400);
    const { person } = (await call("POST", "/v1/people", { name: "Sam", birthMonth: 5, birthDay: 4, keepInTouchDays: 30, relation: "" })).body;
    await call("POST", `/v1/people/${person.id}/entries`, { kind: "contact", body: "Called", occurredOn: today(-40) });
    const gift = (await call("POST", `/v1/people/${person.id}/entries`, { kind: "gift", body: "Kettle" })).body.entry;
    await call("PATCH", `/v1/people/entries/${gift.id}`, { givenOn: today() });
    const [sam] = (await call("GET", "/v1/people")).body.people;
    expect(sam).toMatchObject({ name: "Sam", lastContact: { on: today(-40) }, helloDueOn: today(-10), birthday: { on: expect.any(String) } });
    expect(sam.relation).toBeUndefined();
    expect(sam.entries).toHaveLength(2);
    expect((await call("GET", "/v1/search?q=sam")).body.hits).toMatchObject([{ kind: "person" }]);

    await call("DELETE", `/v1/people/${person.id}`);
    expect((await call("GET", "/v1/people")).body.people).toEqual([]);
    expect((await call("GET", "/v1/deleted")).body.records).toMatchObject([{ kind: "person", title: "Sam" }]);
    expect((await call("POST", `/v1/deleted/person/${person.id}/restore`, {})).status).toBe(200);
    expect((await call("GET", "/v1/people")).body.people).toHaveLength(1);
  });

  it("can be filled from chat without doubling a person", async () => {
    const { call } = setup();
    const note = (input: object) => call("POST", "/v1/tools/person.note/invoke", { input });
    await note({ name: "Sam Lee", kind: "contact" });
    await note({ name: "sam", kind: "gift", body: "Kettle" });
    const { people } = (await call("GET", "/v1/people")).body;
    expect(people).toHaveLength(1);
    expect(people[0].entries).toHaveLength(2);
  });
});

describe("house file", () => {
  it("links a thing to its repeating task and past work", async () => {
    const { call, routine, mark } = setup();
    const { thing } = (await call("POST", "/v1/house", {
      name: "Furnace", model: "X100", parts: [{ name: "Filter", size: "16x25x1" }], links: [{ label: "Manual", url: "https://example.com/m.pdf" }], warrantyUntil: "2030-01-01"
    })).body;
    const filter = await routine("Change the furnace filter", { basis: "completion", every: { count: 90, unit: "day" } });
    await mark(filter.id, today(-5));
    await call("PUT", `/v1/items/${filter.id}/extras`, { thingId: thing.id });
    await call("POST", `/v1/house/${thing.id}/work`, { what: "Tune-up", doneOn: "2026-01-05", cost: 120 });
    expect((await call("GET", "/v1/house")).body.things).toMatchObject([{
      name: "Furnace", work: [{ what: "Tune-up", cost: 120 }], tasks: [{ title: "Change the furnace filter", doneOn: [today(-5)], dueOn: today(85) }]
    }]);
    expect((await call("PATCH", `/v1/house/${thing.id}`, { links: [{ url: "javascript:alert(1)" }] })).status).toBeGreaterThanOrEqual(400);
  });
});

describe("speak a list", () => {
  const split = (text: string) => splitByRules(text, "2026-12-27").map(({ kind, title, dueOn }) => [kind, title, ...(dueOn ? [dueOn] : [])].join(": "));
  it("tells tasks from shopping", () => {
    expect(split("Um, I need to call the dentist tomorrow, buy milk, eggs and bread, and fix the back door by Friday")).toEqual([
      "task: Call the dentist: 2026-12-28", "shopping: Milk", "shopping: Eggs", "shopping: Bread", "task: Fix the back door: 2027-01-01"
    ]);
    expect(split("pick up the kids and then get some paper towels. add batteries to the shopping list")).toEqual([
      "task: Pick up the kids", "shopping: Paper towels", "shopping: Batteries"
    ]);
    expect(split("research salt and pepper mills")).toEqual(["task: Research salt and pepper mills"]);
  });

  it("uses the AI's split when it is valid and the rules when it is not", async () => {
    const ai = (input: unknown): AiProvider => Object.assign(new NoopAiProvider(), {
      name: "test", getStatus: async () => ({ ready: true }), interpret: async () => ({ toolCalls: [{ name: "capture.split", input }] })
    }) as unknown as AiProvider;
    expect(await splitCapture(ai({ entries: [{ kind: "shopping", title: "Milk" }] }), user, "milk", "2026-12-27")).toEqual({ by: "ai", drafts: [{ kind: "shopping", title: "Milk" }] });
    expect((await splitCapture(ai({ entries: [{ kind: "email", title: "x" }] }), user, "call mom", "2026-12-27")).by).toBe("rules");
  });

  it("saves only what was checked, and says when speech is not set up", async () => {
    const { app, call } = setup();
    const { body } = await call("POST", "/v1/capture/save", { drafts: [{ kind: "shopping", title: "Milk", quantity: "2" }, { kind: "task", title: "Call the bank", dueOn: today(1) }] });
    expect(body.saved.map((entry: { kind: string }) => entry.kind)).toEqual(["shopping", "task"]);
    expect((await call("GET", "/v1/capture")).body).toEqual({ speech: false });
    const sent = await app.inject({ method: "POST", url: "/v1/capture/transcribe", headers: { "content-type": "audio/webm;codecs=opus" }, payload: Buffer.from("x") });
    expect(sent.statusCode).toBe(503);
  });
});
