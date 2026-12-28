import { describe, expect, it } from "vitest";
import { calculateRecurrenceState, isBeforeMinimumInterval } from "./recurrence.js";
import {
  breaksMinimumGap,
  describeRule,
  legacyRuleFromPolicy,
  localKeyToIso,
  policyFieldsForRule,
  previewSchedule,
  scheduleHistory,
  scheduleRuleSchema,
  scheduleStatus,
  type ScheduleRuleInput
} from "./schedule-rule.js";
import type { RecurrenceEvent, RecurrencePolicy } from "./types.js";

const rule = (input: ScheduleRuleInput) => scheduleRuleSchema.parse(input);
const due = (input: ScheduleRuleInput, completions: string[], today: string, skips: string[] = []) =>
  scheduleStatus(rule(input), { completions, skips }, today).dueKey;

let sequence = 0;
function event(occurredAt: string, eventType: RecurrenceEvent["eventType"] = "completed"): RecurrenceEvent {
  sequence += 1;
  return {
    id: `event-${sequence}`,
    userId: "local-owner",
    itemId: "item",
    recurrencePolicyId: "policy",
    eventType,
    occurredAt,
    createdAt: new Date(Date.UTC(2027, 0, 1, 0, 0, sequence)).toISOString(),
    payload: {}
  } as unknown as RecurrenceEvent;
}
function policy(input: ScheduleRuleInput): RecurrencePolicy {
  const parsed = rule(input);
  return {
    ...policyFieldsForRule(parsed),
    id: "policy",
    userId: "local-owner",
    itemId: "item",
    status: "active",
    metadata: { rule: parsed },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  } as unknown as RecurrencePolicy;
}

// 2026-12-28 is a Monday.
const shot: ScheduleRuleInput = {
  basis: "completion", every: { count: 7, unit: "day" }, minGapDays: 7, startDate: "2026-12-01"
};
const monWedFri: ScheduleRuleInput = {
  basis: "calendar", every: { count: 1, unit: "week" }, weekdays: ["MO", "WE", "FR"], startDate: "2026-12-28"
};

describe("a dose that needs at least seven days between", () => {
  it("counts from the last actual dose, so a late dose moves every later one", () => {
    expect(due(shot, [], "2026-12-01")).toBe("2026-12-01");
    expect(due(shot, ["2026-12-01"], "2026-12-02")).toBe("2026-12-08");
    // Two days late: stays due, then the next is seven days after the late one.
    expect(due(shot, ["2026-12-01"], "2026-12-10")).toBe("2026-12-08");
    expect(due(shot, ["2026-12-01", "2026-12-10"], "2026-12-10")).toBe("2026-12-17");
  });

  it("flags anything sooner than the gap, on either side of a recorded dose", () => {
    const parsed = rule(shot);
    expect(breaksMinimumGap(parsed, ["2026-12-10"], "2026-12-16")).toBe(true);
    expect(breaksMinimumGap(parsed, ["2026-12-10"], "2026-12-17")).toBe(false);
    expect(breaksMinimumGap(parsed, ["2026-12-10"], "2026-12-05")).toBe(true);
    expect(breaksMinimumGap(parsed, ["2026-12-10"], "2026-12-03")).toBe(false);
    expect(breaksMinimumGap(parsed, ["2026-12-10"], "2026-12-10")).toBe(false);
  });

  it("uses calendar days, not 24-hour spans", () => {
    // 11 PM Chicago on Dec 10, then 7 AM Chicago on Dec 17: less than 168 hours, but seven days.
    const events = [event("2026-12-11T05:00:00.000Z")];
    expect(isBeforeMinimumInterval(policy(shot), "2026-12-17T13:00:00.000Z", events)).toBe(false);
    expect(isBeforeMinimumInterval(policy(shot), "2026-12-17T05:30:00.000Z", events)).toBe(true);
    expect(calculateRecurrenceState(policy(shot), events, "2026-12-12T18:00:00.000Z").nextDueAt)
      .toBe("2026-12-17T18:00:00.000Z");
  });

  it("goes back to the earlier dose after an undo", () => {
    const events = [event("2026-12-01T18:00:00.000Z"), event("2026-12-10T18:00:00.000Z"), event("2026-12-10T18:00:00.000Z", "deferred")];
    expect(scheduleHistory(events, "America/Chicago").completions).toEqual(["2026-12-01"]);
    expect(calculateRecurrenceState(policy(shot), events, "2026-12-10T20:00:00.000Z").nextDueAt).toBe("2026-12-08T18:00:00.000Z");
  });

  it("can wait for an allowed weekday without breaking the gap", () => {
    // Dec 10 is a Thursday; seven days later is Thursday, so Sunday the 20th.
    expect(due({ ...shot, allowedWeekdays: ["SU"] }, ["2026-12-10"], "2026-12-11")).toBe("2026-12-20");
  });
});

describe("calendar rules", () => {
  it("repeats on chosen weekdays", () => {
    expect(previewSchedule(rule(monWedFri), { completions: [], skips: [] }, "2026-12-28", 4))
      .toEqual(["2026-12-28", "2026-12-30", "2027-01-01", "2027-01-04"]);
    expect(due(monWedFri, ["2026-12-28"], "2026-12-28")).toBe("2026-12-30");
    expect(due(monWedFri, [], "2026-12-28", ["2026-12-28"])).toBe("2026-12-30");
  });

  it("keeps a missed date due, or skips it when asked", () => {
    expect(due(monWedFri, ["2026-12-28"], "2026-12-31")).toBe("2026-12-30");
    expect(due({ ...monWedFri, ifMissed: "skip" }, ["2026-12-28"], "2026-12-31")).toBe("2027-01-01");
    // Doing the missed one on Thursday does not use up Friday.
    expect(due(monWedFri, ["2026-12-28", "2026-12-31"], "2026-12-31")).toBe("2027-01-01");
  });

  it("handles every second week", () => {
    expect(previewSchedule(rule({ ...monWedFri, weekdays: ["MO"], every: { count: 2, unit: "week" } }), { completions: [], skips: [] }, "2026-12-28", 3))
      .toEqual(["2026-12-28", "2027-01-11", "2027-01-25"]);
  });

  it("handles month ends and named weekdays", () => {
    const none = { completions: [], skips: [] };
    const month: ScheduleRuleInput = { basis: "calendar", every: { count: 1, unit: "month" }, startDate: "2027-01-01" };
    expect(previewSchedule(rule({ ...month, monthDay: -1 }), none, "2027-01-01", 3)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(previewSchedule(rule({ ...month, monthDay: 31 }), none, "2027-01-01", 3)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(previewSchedule(rule({ ...month, nthWeekday: { nth: 2, weekday: "TU" } }), none, "2027-01-01", 2)).toEqual(["2027-01-12", "2027-02-09"]);
    expect(previewSchedule(rule({ ...month, nthWeekday: { nth: -1, weekday: "FR" } }), none, "2027-01-01", 2)).toEqual(["2027-01-29", "2027-02-26"]);
  });

  it("handles leap days", () => {
    expect(previewSchedule(rule({ basis: "calendar", every: { count: 1, unit: "year" }, startDate: "2028-02-29" }), { completions: [], skips: [] }, "2028-02-29", 2))
      .toEqual(["2028-02-29", "2029-02-28"]);
  });

  it("rests outside its months", () => {
    expect(due({ ...monWedFri, activeMonths: [4, 5] }, [], "2026-12-28")).toBe("2027-04-02");
    expect(due({ ...shot, activeMonths: [4] }, ["2026-12-10"], "2026-12-11")).toBe("2027-04-01");
  });
});

describe("targets", () => {
  const gym: ScheduleRuleInput = { basis: "target", target: { count: 3, windowDays: 7 }, minGapDays: 2, startDate: "2026-12-01" };
  it("asks again when the gap allows and rests once the goal is met", () => {
    expect(due(gym, [], "2026-12-10")).toBe("2026-12-10");
    expect(due(gym, ["2026-12-10"], "2026-12-10")).toBe("2026-12-12");
    const met = scheduleStatus(rule(gym), { completions: ["2026-12-10", "2026-12-12", "2026-12-14"], skips: [] }, "2026-12-14");
    expect(met).toMatchObject({ remaining: 0, dueKey: "2026-12-17" });
  });
  it("refuses goals the gap makes impossible", () => {
    expect(scheduleRuleSchema.safeParse({ ...gym, minGapDays: 4 }).success).toBe(false);
  });
});

describe("ends", () => {
  it("ends after a number of times and reopens on undo", () => {
    const course = { ...shot, endAfterCount: 2 };
    expect(scheduleStatus(rule(course), { completions: ["2026-12-01", "2026-12-08"], skips: [] }, "2026-12-08").ended).toBe(true);
    expect(due(course, ["2026-12-01"], "2026-12-08")).toBe("2026-12-08");
    expect(previewSchedule(rule(course), { completions: [], skips: [] }, "2026-12-01")).toEqual(["2026-12-01", "2026-12-08"]);
  });
  it("ends on a date", () => {
    expect(scheduleStatus(rule({ ...shot, endDate: "2026-12-10" }), { completions: ["2026-12-05"], skips: [] }, "2026-12-06").ended).toBe(true);
  });
});

describe("times and wording", () => {
  it("keeps the wall-clock time across a clock change", () => {
    expect(localKeyToIso("2027-03-13", "America/Chicago", "09:00")).toBe("2027-03-13T15:00:00.000Z");
    expect(localKeyToIso("2027-03-14", "America/Chicago", "09:00")).toBe("2027-03-14T14:00:00.000Z");
    expect(localKeyToIso("2027-11-07", "America/Chicago", "00:00")).toBe("2027-11-07T05:00:00.000Z");
  });
  it("describes rules in plain words", () => {
    expect(describeRule(rule(shot))).toBe("7 days after it was last done, at least 7 days apart");
    expect(describeRule(rule(monWedFri))).toBe("Every week on Monday, Wednesday and Friday");
  });
  it("turns an older schedule into one that can be edited", () => {
    const legacy = { type: "completion_based", intervalDays: 7, minimumIntervalDays: 7, createdAt: "2026-06-02T15:00:00.000Z", metadata: {} } as unknown as RecurrencePolicy;
    expect(rule(legacyRuleFromPolicy(legacy, "America/Chicago"))).toMatchObject({ basis: "completion", every: { count: 7, unit: "day" }, minGapDays: 7 });
  });
  it("rejects dates that do not exist", () => {
    expect(scheduleRuleSchema.safeParse({ ...shot, startDate: "2026-02-30" }).success).toBe(false);
  });
});
