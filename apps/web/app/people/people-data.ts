import { api, formatDay, localTimezone } from "../client";

export type LinkedTask = { id: string; title: string; status: string; repeats: boolean; doneOn: string[]; dueOn?: string };
export type PersonEntry = { id: string; kind: "contact" | "gift" | "note"; body: string; occurredOn: string; givenOn?: string };
export type Person = {
  id: string; name: string; relation?: string; birthMonth?: number; birthDay?: number; birthYear?: number; contact?: string; notes?: string;
  keepInTouchDays?: number; entries: PersonEntry[]; tasks: LinkedTask[];
  birthday?: { on: string; inDays: number; turning?: number };
  lastContact?: { on: string; body: string };
  helloDueOn?: string;
};
export type PeopleList = { today: string; people: Person[] };

export const loadPeople = () => api<PeopleList>(`/v1/people?timezone=${encodeURIComponent(localTimezone())}`);

export function birthdayText({ on, inDays, turning }: NonNullable<Person["birthday"]>): string {
  const when = inDays === 0 ? "today" : inDays === 1 ? "tomorrow" : formatDay(on, inDays < 7 ? { weekday: "long" } : { month: "short", day: "numeric" });
  return `Birthday ${when}${turning ? `, turning ${turning}` : ""}`;
}

/** "in October", "3 days ago": the way people say it. */
export function lastSeenText(on: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(on)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 21) return `${days} days ago`;
  return `in ${formatDay(on, on.slice(0, 4) === today.slice(0, 4) || days < 300 ? { month: "long" } : { month: "long", year: "numeric" })}`;
}
