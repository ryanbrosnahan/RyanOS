import { InMemoryHomeStore, InMemoryRyanStore, localKey, addDaysToKey, purchaseCadence, scheduleWord } from "@ryanos/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { readBackupStatus } from "../src/backup-status.js";
import { inQuietHours, nudgeCandidates, nudgeSettingsSchema, runNudges } from "../src/nudges.js";

const zone = "America/Chicago";
const user = "local-owner";
const apps: Array<ReturnType<typeof buildApp>> = [];
function setup() {
  const store = new InMemoryRyanStore();
  const app = buildApp({ store, authMode: "dev-local" });
  apps.push(app);
  const call = async (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) => {
    const response = await app.inject({ method, url, ...(payload ? { payload } : {}) });
    return { status: response.statusCode, body: response.json() };
  };
  return { store, call };
}
afterEach(async () => { await Promise.all(apps.splice(0).map((app) => app.close())); });

const today = () => localKey(new Date().toISOString(), zone);
const shot = (startDate: string) => ({ basis: "completion", every: { count: 7, unit: "day" }, minGapDays: 7, startDate, timezone: zone });

describe("repeating tasks through the API", () => {
  it("moves the next dose from the last actual one and asks before recording one too soon", async () => {
    const { store, call } = setup();
    const item = await store.createItem({ userId: user, kind: "habit", title: "Weekly shot", dueAt: "2026-01-05T18:00:00.000Z" });
    const start = addDaysToKey(today(), -9);
    const saved = await call("PUT", `/v1/items/${item.id}/schedule`, { rule: shot(start) });
    expect(saved.status).toBe(200);
    expect(saved.body.item.dueAt).toBeUndefined();
    expect(saved.body.item.recurrence.summary).toContain("at least 7 days apart");

    const record = (day: string, completed = true, allowEarly = false) =>
      call("POST", `/v1/items/${item.id}/recurrence-days/${day}`, { completed, allowEarly, timezone: zone, referenceDate: today() });
    // Two days late.
    const late = addDaysToKey(today(), -2);
    const done = await record(late);
    expect(localKey(done.body.item.recurrence.state.nextDueAt, zone)).toBe(addDaysToKey(late, 7));
    expect(done.body.item.hiddenUntil).toBe(addDaysToKey(late, 6));

    expect((await record(today())).status).toBe(409);
    expect((await call("GET", `/v1/items/${item.id}/schedule`)).body.history.completions).toEqual([late]);
    expect((await record(today(), true, true)).status).toBe(200);
    const undone = await record(today(), false);
    expect(localKey(undone.body.item.recurrence.state.nextDueAt, zone)).toBe(addDaysToKey(late, 7));
  });

  it("asks before a chat completion that is too soon", async () => {
    const { store, call } = setup();
    const item = await store.createItem({ userId: user, kind: "habit", title: "Weekly shot" });
    await call("PUT", `/v1/items/${item.id}/schedule`, { rule: shot(today()) });
    const complete = () => call("POST", "/v1/tools/item.complete/invoke", { input: { itemRef: item.id } });
    expect((await complete()).body.status).toBe("applied");
    expect((await complete()).body.status).toBe("applied"); // the same day again is not a second dose
    await call("POST", `/v1/items/${item.id}/recurrence-days/${today()}`, { completed: false, timezone: zone });
    await call("POST", `/v1/items/${item.id}/recurrence-days/${addDaysToKey(today(), -3)}`, { completed: true, timezone: zone });
    expect((await complete()).body.status).toBe("needs_confirmation");
  });

  it("finishes a course after its last dose, and undo reopens it", async () => {
    const { store, call } = setup();
    const item = await store.createItem({ userId: user, kind: "habit", title: "Course" });
    await call("PUT", `/v1/items/${item.id}/schedule`, { rule: { ...shot(today()), endAfterCount: 1 } });
    const url = `/v1/items/${item.id}/recurrence-days/${today()}`;
    expect((await call("POST", url, { completed: true, timezone: zone })).body.item.status).toBe("done");
    expect((await call("POST", url, { completed: false, timezone: zone })).body.item.status).toBe("open");
  });

  it("keeps history when repeating is stopped and started again", async () => {
    const { store, call } = setup();
    const item = await store.createItem({ userId: user, kind: "habit", title: "Stretch" });
    await call("PUT", `/v1/items/${item.id}/schedule`, { rule: shot(today()) });
    await call("POST", `/v1/items/${item.id}/recurrence-days/${today()}`, { completed: true, timezone: zone });
    expect((await call("DELETE", `/v1/items/${item.id}/schedule`)).status).toBe(200);
    expect((await call("GET", `/v1/items/${item.id}/schedule`)).body).toEqual({ repeats: false });
    await call("PUT", `/v1/items/${item.id}/schedule`, { rule: shot(today()) });
    expect((await call("GET", `/v1/items/${item.id}/schedule`)).body.history.completions).toEqual([today()]);
  });

  it("explains a rule that cannot work", async () => {
    const { call } = setup();
    const bad = await call("POST", "/v1/schedule/preview", { rule: { basis: "target", target: { count: 3, windowDays: 7 }, minGapDays: 5, startDate: today() } });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain("minimum gap");
  });
});

describe("editing, search and restore", () => {
  it("edits a task and remembers what it said", async () => {
    const { store, call } = setup();
    const item = await store.createItem({ userId: user, kind: "task", title: "Old", dueAt: "2026-12-30T18:00:00.000Z" });
    const edited = await call("PATCH", `/v1/items/${item.id}`, { title: "New", dueAt: null, priority: "high" });
    expect(edited.body.item).toMatchObject({ title: "New", priority: "high" });
    expect(edited.body.item.dueAt).toBeUndefined();
    expect(store.itemEvents.at(-1)?.payload).toMatchObject({ previous: { title: "Old", dueAt: "2026-12-30T18:00:00.000Z" } });
    expect((await call("PATCH", `/v1/items/${item.id}`, { areaId: "nope" })).status).toBe(400);
  });

  it("finds words, tasks and shopping, but not deleted ones, and brings deleted ones back", async () => {
    const { store, call } = setup();
    const item = await store.createItem({ userId: user, kind: "task", title: "Buy coffee filters", body: "size 4" });
    await call("POST", "/v1/shopping/items", { name: "Coffee" });
    const titles = async () => (await call("GET", "/v1/search?q=coffee")).body.hits.map((hit: { title: string }) => hit.title).sort();
    expect(await titles()).toEqual(["Buy coffee filters", "Coffee"]);
    expect((await call("GET", "/v1/search?q=size%20coffee")).body.hits).toHaveLength(1);
    await call("DELETE", `/v1/items/${item.id}`, {});
    expect(await titles()).toEqual(["Coffee"]);
    const deleted = (await call("GET", "/v1/deleted")).body.records;
    expect(deleted).toMatchObject([{ kind: "task", id: item.id, title: "Buy coffee filters" }]);
    expect((await call("POST", `/v1/deleted/task/${item.id}/restore`, {})).status).toBe(200);
    expect(await titles()).toEqual(["Buy coffee filters", "Coffee"]);
    expect((await call("POST", `/v1/deleted/task/${item.id}/restore`, {})).status).toBe(404);
  });
});

describe("shopping list and menu counts", () => {
  it("removes an item without counting it as bought, and puts it back", async () => {
    const { store, call } = setup();
    const item = (await call("POST", "/v1/shopping/items", { name: "Rice" })).body.item;
    expect((await call("GET", "/v1/counts")).body.shopping).toBe(1);
    expect((await call("PATCH", `/v1/shopping/items/${item.id}`, { deleted: true })).body.items).toEqual([]);
    expect((await call("GET", "/v1/counts")).body.shopping).toBe(0);
    const purchases = await new InMemoryHomeStore(store).listPurchases(user);
    expect(purchases).toEqual([]);
    expect((await call("POST", `/v1/deleted/shopping/${item.id}/restore`, {})).status).toBe(200);
    expect((await call("GET", "/v1/shopping/list")).body.items).toMatchObject([{ name: "Rice", checked: false }]);
  });

  it("counts open tasks by area", async () => {
    const { store, call } = setup();
    await store.createItem({ userId: user, kind: "task", title: "Sweep", areaId: "area-home" });
    await store.createItem({ userId: user, kind: "task", title: "Loose end" });
    expect((await call("GET", "/v1/counts")).body).toMatchObject({ areas: { "area-home": 1 }, unassigned: 1 });
  });
});

describe("taking everything with you", () => {
  it("includes deleted records", async () => {
    const { store, call } = setup();
    const item = await store.createItem({ userId: user, kind: "task", title: "Gone" });
    await call("DELETE", `/v1/items/${item.id}`, {});
    expect((await call("GET", "/v1/export")).body.data.items).toMatchObject([{ title: "Gone" }]);
  });
});

describe("practice", () => {
  it("waits longer for words that are known and comes back tomorrow for forgotten ones", () => {
    const first = scheduleWord(undefined, "good", "2026-12-27");
    expect(first).toMatchObject({ intervalDays: 2, dueOn: "2026-12-29" });
    const second = scheduleWord(first, "good", "2026-12-29");
    expect(second.intervalDays).toBeGreaterThan(first.intervalDays);
    expect(scheduleWord(second, "again", "2027-01-05")).toMatchObject({ intervalDays: 1, dueOn: "2027-01-06" });
  });
  it("takes an answered word out of today's cards", async () => {
    const { store, call } = setup();
    await store.createVocabularyEntry({ userId: user, term: "saudade", normalizedTerm: "saudade", definition: "longing" });
    await store.createVocabularyEntry({ userId: user, term: "blank", normalizedTerm: "blank" });
    const cards = (await call("GET", "/v1/practice")).body.cards;
    expect(cards.map((card: { term: string }) => card.term)).toEqual(["saudade"]);
    await call("POST", `/v1/practice/${cards[0].id}`, { grade: "good" });
    expect((await call("GET", "/v1/practice")).body).toMatchObject({ cards: [], doneToday: 1 });
  });
});

describe("staples", () => {
  it("needs three shopping days before guessing", () => {
    expect(purchaseCadence(["2026-12-01", "2026-12-15"])).toBeUndefined();
    expect(purchaseCadence(["2026-12-01", "2026-12-01", "2026-12-15", "2026-12-29"])).toEqual({ everyDays: 14, nextOn: "2027-01-12" });
  });
});

describe("weekly review", () => {
  it("lists stuck tasks, and letting one go keeps it", async () => {
    const { store, call } = setup();
    const late = await store.createItem({ userId: user, kind: "task", title: "Late", dueAt: "2026-01-01T18:00:00.000Z" });
    const later = await store.createItem({ userId: user, kind: "task", title: "Keep me", dueAt: "2026-01-02T18:00:00.000Z" });
    const review = async () => (await call("GET", "/v1/review")).body;
    const first = await review();
    expect(first.stuck).toHaveLength(2);
    await call("PATCH", `/v1/items/${late.id}`, { status: "cancelled" });
    await call("POST", "/v1/review", { weekStart: first.weekStart, keep: later.id });
    expect((await review()).stuck).toEqual([]);
    expect(await store.getItem(late.id)).toMatchObject({ status: "cancelled" });
    await call("POST", "/v1/review", { weekStart: first.weekStart, complete: true, notes: "Good week" });
    expect(await review()).toMatchObject({ notes: "Good week", completedAt: expect.any(String) });
  });
});

describe("nudges", () => {
  const settings = nudgeSettingsSchema.parse({ enabled: true });
  const facts = { items: [{ id: "a", title: "Water plants", dueNow: true }], practiceDue: 0, reviewDone: false };
  // 2026-12-28 is a Monday; Chicago is six hours behind UTC.
  const at = (hour: number) => new Date(Date.UTC(2026, 11, 28, hour + 6));

  it("are off by default", async () => {
    const { call } = setup();
    expect((await call("GET", "/v1/nudges")).body.settings.enabled).toBe(false);
  });
  it("stay silent overnight", () => {
    expect(inQuietHours(settings, "23:00")).toBe(true);
    expect(inQuietHours(settings, "07:59")).toBe(true);
    expect(inQuietHours(settings, "08:00")).toBe(false);
    expect(nudgeCandidates(settings, facts, at(7))).toEqual([]);
  });
  it("can leave titles out of Telegram", () => {
    const [nudge] = nudgeCandidates({ ...settings, showTitles: false }, facts, at(9));
    expect(nudge?.text).toBe("1 thing due today in RyanOS.");
  });
  it("send once, respect the limit and retry after a failure", async () => {
    const store = new InMemoryRyanStore();
    const home = new InMemoryHomeStore(store);
    await store.upsertUserIntegrationSetting({ userId: user, integrationId: "nudges", enabled: true, metadata: { dailyLimit: 1 } });
    await store.upsertProviderAccount({ userId: user, provider: "telegram", externalAccountId: "1", status: "active", metadata: { chatId: "42" } });
    const sent: string[] = [];
    let broken = true;
    const run = () => runNudges({
      store, home, now: at(9), facts: async () => ({ ...facts, items: [...facts.items, { id: "b", title: "Shot", dueNow: true, at: "08:30" }] }),
      send: async (_chat, text) => { if (broken) throw new Error("offline"); sent.push(text); }
    });
    expect(await run()).toMatchObject({ sent: 0, failed: 1 });
    broken = false;
    await run();
    await run();
    expect(sent).toEqual(["It's time for: Shot"]);
  });
});

describe("backup report", () => {
  it("says so when backups were never set up", async () => {
    expect(await readBackupStatus(undefined)).toEqual({ state: "not_set_up" });
    expect(await readBackupStatus("/nonexistent/status.json")).toEqual({ state: "not_set_up" });
  });
});
