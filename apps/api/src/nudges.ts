import { localKey, localKeyToIso, type HomeStore, type RyanStore } from "@ryanos/core";
import { z } from "zod";
import { weekStartOf } from "./home-routes.js";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** Off until turned on. Titles go through Telegram, so they can be left out. */
export const nudgeSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  timezone: z.string().default("America/Chicago"),
  quietStart: time.default("21:00"),
  quietEnd: time.default("08:00"),
  dailyLimit: z.number().int().min(1).max(10).default(3),
  morning: z.boolean().default(true),
  timed: z.boolean().default(true),
  review: z.boolean().default(true),
  practice: z.boolean().default(false),
  showTitles: z.boolean().default(true)
});
export type NudgeSettings = z.infer<typeof nudgeSettingsSchema>;

export async function nudgeSettings(store: RyanStore, userId: string): Promise<NudgeSettings> {
  const saved = await store.getUserIntegrationSetting(userId, "nudges");
  const parsed = nudgeSettingsSchema.safeParse({ ...saved?.metadata, enabled: saved?.enabled ?? false });
  return parsed.success ? parsed.data : nudgeSettingsSchema.parse({});
}

export async function telegramChatId(store: RyanStore, userId: string): Promise<string | undefined> {
  const account = (await store.listProviderAccounts({ userId, provider: "telegram" }))
    .find((candidate) => candidate.status === "active" && typeof candidate.metadata.chatId === "string");
  return account?.metadata.chatId as string | undefined;
}

export function inQuietHours(settings: Pick<NudgeSettings, "quietStart" | "quietEnd">, clock: string): boolean {
  const { quietStart, quietEnd } = settings;
  if (quietStart === quietEnd) return false;
  return quietStart < quietEnd ? clock >= quietStart && clock < quietEnd : clock >= quietStart || clock < quietEnd;
}

export type NudgeItem = { id: string; title: string; dueNow: boolean; at?: string };
export type NudgeFacts = { items: NudgeItem[]; practiceDue: number; reviewDone: boolean };

/** What could be said right now, most useful first. Each key is only ever sent once. */
export function nudgeCandidates(settings: NudgeSettings, facts: NudgeFacts, now: Date): Array<{ key: string; text: string }> {
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: settings.timezone, hour: "2-digit", minute: "2-digit" }).format(now);
  if (inQuietHours(settings, clock)) return [];
  const today = localKey(now.toISOString(), settings.timezone);
  const candidates: Array<{ key: string; text: string }> = [];
  if (settings.timed) {
    for (const item of facts.items) {
      if (item.at === undefined || item.at > clock) continue;
      candidates.push({
        key: `timed:${item.id}:${today}`,
        text: settings.showTitles ? `It's time for: ${item.title}` : "Something you planned for now is ready in RyanOS."
      });
    }
  }
  const due = facts.items.filter((item) => item.dueNow);
  // A morning summary at 4 PM is noise, so it only goes out before noon.
  if (settings.morning && clock < "12:00" && due.length > 0) {
    const titles = due.slice(0, 5).map((item) => `• ${item.title}`).join("\n");
    const more = due.length > 5 ? `\nand ${due.length - 5} more` : "";
    const count = `${due.length} thing${due.length === 1 ? "" : "s"} due today`;
    candidates.push({ key: `morning:${today}`, text: settings.showTitles ? `${count}:\n${titles}${more}` : `${count} in RyanOS.` });
  }
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: settings.timezone, weekday: "short" }).format(now);
  if (settings.review && weekday === "Sun" && clock >= "16:00" && !facts.reviewDone) {
    candidates.push({ key: `review:${weekStartOf(today)}`, text: "Your weekly review is ready whenever you are. It takes about five minutes." });
  }
  if (settings.practice && clock >= "17:00" && facts.practiceDue >= 5) {
    candidates.push({ key: `practice:${today}`, text: `${facts.practiceDue} words are ready to practice.` });
  }
  return candidates;
}

/** Sends at most one nudge per run and never more than the daily limit. */
export async function runNudges(input: {
  store: RyanStore;
  home: HomeStore;
  facts: (userId: string, settings: NudgeSettings, today: string) => Promise<NudgeFacts>;
  send: (chatId: string, text: string) => Promise<void>;
  now?: Date;
}): Promise<{ users: number; sent: number; failed: number }> {
  const now = input.now ?? new Date();
  const result = { users: 0, sent: 0, failed: 0 };
  for (const saved of await input.store.listUserIntegrationSettingsForIntegration("nudges")) {
    if (!saved.enabled) continue;
    const settings = await nudgeSettings(input.store, saved.userId);
    const chatId = await telegramChatId(input.store, saved.userId);
    if (chatId === undefined) continue;
    result.users += 1;
    const today = localKey(now.toISOString(), settings.timezone);
    const sent = await input.home.listNudges(saved.userId, localKeyToIso(today, settings.timezone, "00:00"));
    if (sent.length >= settings.dailyLimit) continue;
    const facts = await input.facts(saved.userId, settings, today);
    for (const candidate of nudgeCandidates(settings, facts, now)) {
      // Claim first: a crash can lose one nudge but can never repeat it.
      if (!await input.home.claimNudge(saved.userId, { ...candidate, sentAt: now.toISOString() })) continue;
      try {
        await input.send(chatId, candidate.text);
        result.sent += 1;
      } catch {
        await input.home.releaseNudge(saved.userId, candidate.key);
        result.failed += 1;
      }
      break;
    }
  }
  return result;
}
