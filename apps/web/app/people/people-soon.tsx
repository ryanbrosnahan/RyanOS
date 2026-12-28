"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { birthdayText, lastSeenText, loadPeople, type PeopleList } from "./people-data";

/** Birthdays in the next two weeks and people it is time to say hello to. */
export function PeopleSoon() {
  const [data, setData] = useState<PeopleList>();
  useEffect(() => {
    const load = () => { void loadPeople().then(setData).catch(() => undefined); };
    load();
    window.addEventListener("ryanos-items-refresh", load);
    return () => window.removeEventListener("ryanos-items-refresh", load);
  }, []);
  if (!data) return null;
  const rows = data.people.flatMap((person) => {
    const birthday = person.birthday && person.birthday.inDays <= 14 ? person.birthday : undefined;
    const overdue = person.helloDueOn !== undefined && person.helloDueOn <= data.today;
    if (!birthday && !overdue) return [];
    const hello = person.lastContact ? `last in touch ${lastSeenText(person.lastContact.on, data.today)}` : "time to say hello";
    const text = [birthday ? birthdayText(birthday) : undefined, overdue ? hello : undefined].filter(Boolean).join(" · ");
    return [{ person, text: text[0]!.toUpperCase() + text.slice(1), order: birthday?.inDays ?? 99 }];
  }).sort((a, b) => a.order - b.order).slice(0, 6);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="people-heading">
      <h2 id="people-heading" className="text-xl font-bold tracking-tight">People</h2>
      <ul className="mt-2 divide-y divide-stone-200">
        {rows.map(({ person, text }) => (
          <li key={person.id} className="py-2">
            <Link href={`/people?id=${person.id}`} className="block hover:underline"><span className="block text-[15px] font-medium text-stone-950">{person.name}</span><span className="block text-sm text-stone-600">{text}</span></Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
