import {
  searchTerms,
  type DeletedKind,
  type DeletedRecord,
  type HomeStore,
  type InboxSnooze,
  type NudgeLogEntry,
  type Purchase,
  type SearchHit,
  type WeeklyReview,
  type WordCard,
  type WordReview
} from "@ryanos/core";
import type { JsonObject, UUID } from "@ryanos/shared";
import type pg from "pg";
import { isUuid, resolveUserId, type RyanDb } from "./identity.js";

/** Fixed names only; nothing from a request reaches these. */
const deletedTables: Record<DeletedKind, string> = {
  task: "items",
  note: "item_progress_notes",
  step: "item_checklist_items",
  shopping: "shopping_list_items",
  word: "vocabulary_entries"
};

/** The person's own records. Accounts, secrets, sessions and logs stay out. */
const exportTables = [
  "areas", "projects", "items", "item_progress_notes", "item_checklist_items", "item_events", "recurrence_policies",
  "recurrence_events", "daily_plans", "shopping_lists", "shopping_list_items", "shopping_catalog_items", "vocabulary_entries",
  "vocabulary_encounters", "vocabulary_reviews", "weekly_reviews", "people", "person_entries", "house_things", "house_work",
  "item_extras", "checklist_rounds", "routine_logs", "item_tags", "shared_content", "opportunities", "messages"
];

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : String(value));
/** Drops empty columns so optional fields are absent rather than null. */
function present<T>(row: Record<string, unknown>): T {
  return Object.fromEntries(Object.entries(row)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value])) as T;
}

export class PostgresHomeStore implements HomeStore {
  constructor(private readonly db: RyanDb, private readonly pool: pg.Pool) {}

  private user(userId: UUID): Promise<UUID> {
    return resolveUserId(this.db, userId);
  }

  async search(userId: UUID, query: string, limit: number): Promise<SearchHit[]> {
    const terms = searchTerms(query);
    if (terms.length === 0) return [];
    const patterns = terms.map((term) => `%${term.replace(/[\\%_]/g, "\\$&")}%`);
    const { rows } = await this.pool.query<Record<string, unknown>>(`
      with hits as (
        select 'task' as kind, id, title, left(body, 200) as detail, status::text as status, null::uuid as "itemId", updated_at as at,
          concat_ws(' ', title, body) as text
        from items where user_id = $1 and deleted_at is null
        union all
        select 'note', n.id, left(n.body, 200), i.title, null, n.item_id, n.occurred_at, n.body
        from item_progress_notes n join items i on i.id = n.item_id
        where n.user_id = $1 and n.deleted_at is null and i.deleted_at is null
        union all
        select 'shopping', id, name, note, case when checked_at is null then 'to buy' else 'bought' end, null, coalesce(checked_at, created_at),
          concat_ws(' ', name, note)
        from shopping_list_items where user_id = $1 and deleted_at is null
        union all
        select 'word', id, term, left(coalesce(nullif(definition, ''), translation), 200), null, null, updated_at,
          concat_ws(' ', term, definition, translation, notes)
        from vocabulary_entries where user_id = $1 and deleted_at is null
        union all
        select 'event', id, title, location, null, null, start_at, concat_ws(' ', title, location)
        from google_calendar_events where user_id = $1 and deleted_at is null and status <> 'cancelled'
        union all
        select 'shared', id, left(coalesce(nullif(manual->>'caption', ''), nullif(result->>'caption', ''), url), 200), url, review, null, created_at,
          concat_ws(' ', url, manual->>'caption', manual->>'notes', result->>'caption', result->>'transcript')
        from shared_content where user_id = $1 and review <> 'dismissed'
        union all
        select 'chat', id, left(text, 200), null, direction, null, occurred_at, text
        from messages where user_id = $1
      )
      select kind, id, title, detail, status, "itemId", at from hits
      where text ilike all($2::text[])
      order by (title ilike $3) desc, (status is not null and status in ('done', 'cancelled')) asc, at desc
      limit $4`, [await this.user(userId), patterns, patterns[0]!.slice(1), limit]);
    return rows.map((row) => present<SearchHit>(row));
  }

  async listDeleted(userId: UUID, limit: number): Promise<DeletedRecord[]> {
    const { rows } = await this.pool.query<Record<string, unknown>>(`
      select * from (
        select 'task' as kind, id, title, deleted_at as "deletedAt", null as "parentTitle" from items where user_id = $1 and deleted_at is not null
        union all
        select 'note', n.id, left(n.body, 200), n.deleted_at, i.title from item_progress_notes n join items i on i.id = n.item_id
          where n.user_id = $1 and n.deleted_at is not null and i.deleted_at is null
        union all
        select 'step', s.id, s.title, s.deleted_at, i.title from item_checklist_items s join items i on i.id = s.item_id
          where s.user_id = $1 and s.deleted_at is not null and i.deleted_at is null
        union all
        select 'shopping', id, name, deleted_at, null from shopping_list_items where user_id = $1 and deleted_at is not null
        union all
        select 'word', id, term, deleted_at, null from vocabulary_entries where user_id = $1 and deleted_at is not null
      ) deleted order by "deletedAt" desc limit $2`, [await this.user(userId), limit]);
    return rows.map((row) => present<DeletedRecord>(row));
  }

  async restore(userId: UUID, kind: DeletedKind, id: UUID): Promise<boolean> {
    if (!isUuid(id)) return false;
    const result = await this.pool.query(
      `update ${deletedTables[kind]} set deleted_at = null, updated_at = now() where user_id = $1 and id = $2 and deleted_at is not null`,
      [await this.user(userId), id]
    );
    return result.rowCount === 1;
  }

  async listSnoozes(userId: UUID, now: string): Promise<InboxSnooze[]> {
    const { rows } = await this.pool.query<Record<string, unknown>>(
      `select kind, ref_id as "refId", snoozed_until as until from inbox_snoozes where user_id = $1 and snoozed_until > $2`,
      [await this.user(userId), now]
    );
    return rows.map((row) => present<InboxSnooze>(row));
  }

  async setSnooze(userId: UUID, snooze: Omit<InboxSnooze, "until"> & { until: string | null }): Promise<void> {
    const user = await this.user(userId);
    if (snooze.until === null) {
      await this.pool.query("delete from inbox_snoozes where user_id = $1 and kind = $2 and ref_id = $3", [user, snooze.kind, snooze.refId]);
      return;
    }
    await this.pool.query(
      `insert into inbox_snoozes(user_id, kind, ref_id, snoozed_until) values ($1, $2, $3, $4)
       on conflict (user_id, kind, ref_id) do update set snoozed_until = excluded.snoozed_until, updated_at = now()`,
      [user, snooze.kind, snooze.refId, snooze.until]
    );
  }

  async listWordCards(userId: UUID): Promise<WordCard[]> {
    const { rows } = await this.pool.query<Record<string, unknown>>(`
      select v.id, v.term, v.language_code as "languageCode", v.definition, v.translation, v.pronunciation,
        v.part_of_speech as "partOfSpeech", v.notes, r.review as last
      from vocabulary_entries v
      left join lateral (
        select json_build_object('id', id, 'entryId', entry_id, 'grade', grade, 'intervalDays', interval_days, 'ease', ease,
          'reviewedAt', reviewed_at, 'dueOn', due_on) as review
        from vocabulary_reviews where entry_id = v.id order by reviewed_at desc, id desc limit 1
      ) r on true
      where v.user_id = $1 and v.deleted_at is null and v.status = 'active'
        and (coalesce(v.definition, '') <> '' or coalesce(v.translation, '') <> '')
      order by v.created_at`, [await this.user(userId)]);
    return rows.map((row) => present<WordCard>(row));
  }

  async addWordReview(userId: UUID, review: Omit<WordReview, "id">): Promise<WordReview> {
    const { rows } = await this.pool.query<{ id: string }>(
      `insert into vocabulary_reviews(user_id, entry_id, grade, interval_days, ease, reviewed_at, due_on)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [await this.user(userId), review.entryId, review.grade, review.intervalDays, review.ease, review.reviewedAt, review.dueOn]
    );
    return { ...review, id: rows[0]!.id };
  }

  async listPurchases(userId: UUID): Promise<Purchase[]> {
    // Removed rows still count: something bought and later tidied away was bought.
    const { rows } = await this.pool.query<{ name: string; at: Date }>(
      `select normalized_name as name, checked_at as at from shopping_list_items where user_id = $1 and checked_at is not null`,
      [await this.user(userId)]
    );
    return rows.map((row) => ({ normalizedName: row.name, at: iso(row.at) }));
  }

  async getWeeklyReview(userId: UUID, weekStart: string): Promise<WeeklyReview | undefined> {
    const { rows } = await this.pool.query<{ completed_at: Date | null; data: JsonObject }>(
      "select completed_at, data from weekly_reviews where user_id = $1 and week_start = $2", [await this.user(userId), weekStart]);
    const row = rows[0];
    return row && { weekStart, data: row.data, ...(row.completed_at ? { completedAt: iso(row.completed_at) } : {}) };
  }

  async saveWeeklyReview(userId: UUID, review: WeeklyReview): Promise<WeeklyReview> {
    await this.pool.query(
      `insert into weekly_reviews(user_id, week_start, completed_at, data) values ($1, $2, $3, $4)
       on conflict (user_id, week_start) do update set completed_at = excluded.completed_at, data = excluded.data, updated_at = now()`,
      [await this.user(userId), review.weekStart, review.completedAt ?? null, JSON.stringify(review.data)]
    );
    return review;
  }

  async claimNudge(userId: UUID, entry: NudgeLogEntry): Promise<boolean> {
    const result = await this.pool.query(
      "insert into nudge_log(user_id, key, body, sent_at) values ($1, $2, $3, $4) on conflict (user_id, key) do nothing",
      [await this.user(userId), entry.key, entry.text, entry.sentAt]
    );
    return result.rowCount === 1;
  }

  async releaseNudge(userId: UUID, key: string): Promise<void> {
    await this.pool.query("delete from nudge_log where user_id = $1 and key = $2", [await this.user(userId), key]);
  }

  async exportData(userId: UUID): Promise<Record<string, unknown[]>> {
    const user = await this.user(userId);
    const data: Record<string, unknown[]> = {};
    for (const table of exportTables) {
      data[table] = (await this.pool.query(`select * from ${table} where user_id = $1`, [user])).rows;
    }
    return data;
  }

  async listNudges(userId: UUID, since: string): Promise<NudgeLogEntry[]> {
    const { rows } = await this.pool.query<Record<string, unknown>>(
      `select key, body as text, sent_at as "sentAt" from nudge_log where user_id = $1 and sent_at >= $2 order by sent_at desc limit 200`,
      [await this.user(userId), since]
    );
    return rows.map((row) => present<NudgeLogEntry>(row));
  }
}
