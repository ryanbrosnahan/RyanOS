import { readFile } from "node:fs/promises";
import { z } from "zod";

/** Written on the host by scripts/ryanos-backup.sh after each run. Holds times, sizes and counts, never data. */
const statusSchema = z.object({
  finishedAt: z.string(),
  ok: z.boolean(),
  message: z.string().default(""),
  sizeBytes: z.number().optional(),
  restoreTest: z.object({ ok: z.boolean(), tables: z.number(), rows: z.number() }).optional(),
  kept: z.number().optional(),
  oldest: z.string().optional(),
  lastGoodAt: z.string().optional()
});

export type BackupStatus =
  | { state: "not_set_up" }
  | ({ state: "ok" | "failed" | "late" } & z.infer<typeof statusSchema>);

const lateAfterMs = 36 * 3_600_000;

export async function readBackupStatus(path = process.env.RYANOS_BACKUP_STATUS_FILE, now = Date.now()): Promise<BackupStatus> {
  if (!path) return { state: "not_set_up" };
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    return { state: "not_set_up" };
  }
  try {
    const status = statusSchema.parse(JSON.parse(raw));
    const state = !status.ok ? "failed" : now - Date.parse(status.finishedAt) > lateAfterMs ? "late" : "ok";
    return { state, ...status };
  } catch {
    return { state: "failed", ok: false, finishedAt: new Date(0).toISOString(), message: "The backup report could not be read." };
  }
}
