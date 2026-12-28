import type { PersonalKind, PersonalRecordMap, PersonalRecords, RecordPatch, Stamped } from "@ryanos/core";
import type { UUID } from "@ryanos/shared";
import type pg from "pg";
import { isUuid, resolveUserId, type RyanDb } from "./identity.js";

/** Fixed names only; nothing from a request reaches the SQL text. */
const tables: Record<PersonalKind, { table: string; columns: string[] }> = {
  extras: {
    table: "item_extras",
    columns: ["item_id", "log_fields", "keep_steps", "remind_at", "waiting_for", "follow_up_on", "after_item_id", "person_id", "thing_id"]
  },
  round: { table: "checklist_rounds", columns: ["item_id", "occurred_on", "steps", "restored_at"] },
  log: { table: "routine_logs", columns: ["item_id", "occurred_on", "happened_at", "site", "weight", "weight_unit", "feeling", "note"] },
  person: {
    table: "people",
    columns: ["name", "relation", "birth_month", "birth_day", "birth_year", "contact", "notes", "keep_in_touch_days"]
  },
  personEntry: { table: "person_entries", columns: ["person_id", "kind", "body", "occurred_on", "given_on"] },
  thing: {
    table: "house_things",
    columns: ["name", "room", "model", "serial", "bought_on", "warranty_until", "notes", "parts", "links"]
  },
  work: { table: "house_work", columns: ["thing_id", "done_on", "what", "who", "cost"] },
  tag: { table: "item_tags", columns: ["item_id", "token", "label", "last_tapped_at"] }
};
const jsonColumns = new Set(["log_fields", "steps", "parts", "links"]);
const camel = (name: string) => name.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase());

function fromRow<T>(row: Record<string, unknown>): Stamped<T> {
  return Object.fromEntries(Object.entries(row)
    .filter(([name, value]) => value !== null && name !== "user_id")
    .map(([name, value]) => [camel(name), name.endsWith("_at") && name !== "remind_at" ? new Date(value as string).toISOString() : value])
  ) as Stamped<T>;
}

export class PostgresPersonalRecords implements PersonalRecords {
  constructor(private readonly db: RyanDb, private readonly pool: pg.Pool) {}

  /** Column and value pairs for the fields that are present, in the table's own order. */
  private fields(kind: PersonalKind, data: Record<string, unknown>, extra: string[] = []): Array<[string, unknown]> {
    return [...tables[kind].columns, ...extra].flatMap((column): Array<[string, unknown]> => {
      const value = data[camel(column)];
      if (value === undefined) return [];
      return [[column, jsonColumns.has(column) && value !== null ? JSON.stringify(value) : value]];
    });
  }

  async list<K extends PersonalKind>(
    userId: UUID, kind: K, where: Partial<PersonalRecordMap[K]> = {}, options: { includeDeleted?: boolean } = {}
  ): Promise<Array<Stamped<PersonalRecordMap[K]>>> {
    const filters = this.fields(kind, where as Record<string, unknown>, ["id"]);
    // A made-up id can never match, and Postgres would reject it as a uuid.
    if (filters.some(([column, value]) => (column === "id" || column.endsWith("_id")) && !isUuid(value as string))) return [];
    const { rows } = await this.pool.query<{ row: Record<string, unknown> }>(
      `select to_jsonb(t) as row from ${tables[kind].table} t where user_id = $1
       ${options.includeDeleted ? "" : "and deleted_at is null"}
       ${filters.map(([column], index) => `and ${column} = $${index + 2}`).join(" ")} order by created_at, id`,
      [await resolveUserId(this.db, userId), ...filters.map(([, value]) => value)]
    );
    return rows.map(({ row }) => fromRow<PersonalRecordMap[K]>(row));
  }

  async create<K extends PersonalKind>(userId: UUID, kind: K, data: Omit<PersonalRecordMap[K], "id">): Promise<Stamped<PersonalRecordMap[K]>> {
    const fields = this.fields(kind, data as Record<string, unknown>);
    const { rows } = await this.pool.query<{ row: Record<string, unknown> }>(
      `insert into ${tables[kind].table} as t (user_id, ${fields.map(([column]) => column).join(", ")})
       values ($1, ${fields.map((_field, index) => `$${index + 2}`).join(", ")}) returning to_jsonb(t) as row`,
      [await resolveUserId(this.db, userId), ...fields.map(([, value]) => value)]
    );
    return fromRow<PersonalRecordMap[K]>(rows[0]!.row);
  }

  async update<K extends PersonalKind>(
    userId: UUID, kind: K, id: UUID, patch: RecordPatch<PersonalRecordMap[K]>
  ): Promise<Stamped<PersonalRecordMap[K]> | undefined> {
    if (!isUuid(id)) return undefined;
    const fields = this.fields(kind, patch as Record<string, unknown>, ["deleted_at"]);
    const { rows } = await this.pool.query<{ row: Record<string, unknown> }>(
      `update ${tables[kind].table} as t set ${["updated_at = now()", ...fields.map(([column], index) => `${column} = $${index + 3}`)].join(", ")}
       where user_id = $1 and id = $2 returning to_jsonb(t) as row`,
      [await resolveUserId(this.db, userId), id, ...fields.map(([, value]) => value)]
    );
    return rows[0] && fromRow<PersonalRecordMap[K]>(rows[0].row);
  }
}
