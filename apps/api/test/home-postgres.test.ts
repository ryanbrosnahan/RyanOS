import { randomUUID } from "node:crypto";
import { createDb, PostgresHomeStore, PostgresPersonalRecords, PostgresRyanStore } from "@ryanos/db";
import { afterAll, describe, expect, it } from "vitest";

// Explicit disposable, already migrated database only. Never falls back to DATABASE_URL.
const connection = process.env.RYANOS_HOME_TEST_DATABASE_URL;
describe.skipIf(!connection)("home features on PostgreSQL", () => {
  const db = connection ? createDb(connection) : undefined;
  const store = db ? new PostgresRyanStore(db.db) : undefined!;
  const home = db ? new PostgresHomeStore(db.db, db.pool) : undefined!;
  const alice = randomUUID();
  const bob = randomUUID();
  afterAll(async () => { await db?.pool.end(); });

  it("searches everything of one person's and treats wildcards as text", async () => {
    const item = await store.createItem({ userId: alice, kind: "task", title: "Buy coffee 100% arabica", body: "whole bean" });
    await store.createItemProgressNote({ userId: alice, itemId: item.id, body: "coffee shop closed" });
    await store.createItem({ userId: bob, kind: "task", title: "Bob's coffee" });
    await store.createVocabularyEntry({ userId: alice, term: "café", normalizedTerm: "café", definition: "coffee house" });
    expect((await home.search(alice, "coffee", 20)).map((hit) => hit.kind).sort()).toEqual(["note", "task", "word"]);
    expect(await home.search(alice, "100% bean", 20)).toHaveLength(1);
    expect(await home.search(alice, "c_ffee", 20)).toHaveLength(0);
    expect(await home.search(alice, "'; drop table items; --", 20)).toHaveLength(0);
  });

  it("exports one person's records and no accounts", async () => {
    const data = await home.exportData(alice);
    expect(data.items).toHaveLength(1);
    expect(Object.keys(data).some((name) => /secret|account|session|token/.test(name))).toBe(false);
  });

  it("restores only the owner's deleted records", async () => {
    const item = await store.createItem({ userId: alice, kind: "task", title: "Gone" });
    await store.updateItem(item.id, { deletedAt: new Date().toISOString() });
    expect(await home.listDeleted(alice, 10)).toMatchObject([{ kind: "task", id: item.id, title: "Gone" }]);
    expect(await home.listDeleted(bob, 10)).toEqual([]);
    expect(await home.restore(bob, "task", item.id)).toBe(false);
    expect(await home.restore(alice, "task", item.id)).toBe(true);
    expect((await store.getItem(item.id))?.deletedAt).toBeUndefined();
  });

  it("remembers snoozes until they pass or are cancelled", async () => {
    const refId = randomUUID();
    const until = "2099-01-01T00:00:00.000Z";
    await home.setSnooze(alice, { kind: "email", refId, until });
    expect(await home.listSnoozes(alice, new Date().toISOString())).toEqual([{ kind: "email", refId, until }]);
    expect(await home.listSnoozes(alice, "2099-01-02T00:00:00.000Z")).toEqual([]);
    await home.setSnooze(alice, { kind: "email", refId, until: null });
    expect(await home.listSnoozes(alice, new Date().toISOString())).toEqual([]);
  });

  it("keeps every practice answer and reads the newest", async () => {
    const word = await store.createVocabularyEntry({ userId: alice, term: "hygge", normalizedTerm: "hygge", definition: "coziness" });
    const answer = (reviewedAt: string, dueOn: string) =>
      home.addWordReview(alice, { entryId: word.id, grade: "good", intervalDays: 2, ease: 2.3, reviewedAt, dueOn });
    await answer("2026-12-01T10:00:00.000Z", "2026-12-03");
    await answer("2026-12-03T10:00:00.000Z", "2026-12-08");
    expect((await home.listWordCards(alice)).find((card) => card.id === word.id)?.last).toMatchObject({ dueOn: "2026-12-08", intervalDays: 2 });
    expect((await db!.pool.query("select count(*)::int as n from vocabulary_reviews where entry_id = $1", [word.id])).rows[0].n).toBe(2);
  });

  it("saves reviews and sends each nudge key once, even at the same moment", async () => {
    await home.saveWeeklyReview(alice, { weekStart: "2026-12-21", data: { notes: "ok" }, completedAt: "2026-12-27T10:00:00.000Z" });
    expect(await home.getWeeklyReview(alice, "2026-12-21")).toEqual({ weekStart: "2026-12-21", data: { notes: "ok" }, completedAt: "2026-12-27T10:00:00.000Z" });
    const entry = { key: "morning:2026-12-27", text: "x", sentAt: "2026-12-27T15:00:00.000Z" };
    const claims = await Promise.all([1, 2, 3, 4].map(() => home.claimNudge(alice, entry)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await home.listNudges(alice, "2026-12-27T00:00:00.000Z")).toEqual([entry]);
  });

  it("clears leftover schedule fields when the rule changes", async () => {
    const item = await store.createItem({ userId: alice, kind: "habit", title: "Switch" });
    const base = { userId: alice, itemId: item.id, status: "active" as const, resetFromCompletion: true, metadata: {} };
    const first = await store.upsertRecurrencePolicy({ ...base, type: "minimum_interval", minimumIntervalDays: 7 });
    const second = await store.upsertRecurrencePolicy({ ...base, type: "target_frequency", targetCount: 3, targetWindowDays: 7 });
    expect(second.id).toBe(first.id);
    expect(second.minimumIntervalDays).toBeUndefined();
  });

  it("keeps personal records apart, exact and restorable", async () => {
    const records = new PostgresPersonalRecords(db!.db, db!.pool);
    const item = await store.createItem({ userId: alice, kind: "task", title: "Shot" });
    const extras = await records.create(alice, "extras", { itemId: item.id, logFields: ["site"], keepSteps: false, remindAt: "19:30" });
    expect(extras).toMatchObject({ logFields: ["site"], remindAt: "19:30", itemId: item.id });
    expect(await records.update(alice, "extras", extras.id, { remindAt: null, followUpOn: "2026-12-31" })).not.toHaveProperty("remindAt");
    expect(await records.list(alice, "extras", { itemId: item.id })).toMatchObject([{ followUpOn: "2026-12-31", keepSteps: false }]);

    const log = await records.create(alice, "log", { itemId: item.id, occurredOn: "2026-12-27", happenedAt: "2026-12-27T20:14:00.000Z", weight: 200.4 });
    expect(log).toMatchObject({ happenedAt: "2026-12-27T20:14:00.000Z", occurredOn: "2026-12-27", weight: 200.4 });
    const steps = [{ id: item.id, title: "Swab_first", checkedAt: "2026-12-27T20:00:00.000Z" }];
    expect((await records.create(alice, "round", { itemId: item.id, occurredOn: "2026-12-27", steps })).steps).toEqual(steps);

    const thing = await records.create(alice, "thing", { name: "Furnace", parts: [{ name: "Filter", size: "16x25x1" }], links: [] });
    expect(await records.update(bob, "thing", thing.id, { name: "Mine" })).toBeUndefined();
    expect(await records.list(bob, "thing")).toEqual([]);
    await records.update(alice, "thing", thing.id, { deletedAt: new Date().toISOString() });
    expect(await records.list(alice, "thing")).toEqual([]);
    expect(await records.update(alice, "thing", thing.id, { deletedAt: null })).toMatchObject({ parts: [{ name: "Filter", size: "16x25x1" }] });
    expect(await records.list(alice, "tag", { token: "'; drop table items; --" })).toEqual([]);
    expect(await records.list(alice, "person", { id: "not-a-uuid" })).toEqual([]);
    expect(Object.keys(await home.exportData(alice))).toEqual(expect.arrayContaining(["people", "house_things", "routine_logs"]));
  });
});
