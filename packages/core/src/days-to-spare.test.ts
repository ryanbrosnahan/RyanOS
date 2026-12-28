import { describe, expect, it } from "vitest";
import { daysToSpare, describeSpare } from "./days-to-spare.js";

// 2026-12-21 is a Monday.
const week = { target: 5, windowDays: 7 };

describe("days to spare", () => {
  it("counts the days that can still be skipped this week", () => {
    const value = daysToSpare({ ...week, today: "2026-12-25", completions: ["2026-12-21", "2026-12-22", "2026-12-24"] });
    expect(value).toMatchObject({ done: 3, spare: 1 });
    expect(describeSpare(value)).toBe("3 of 5 this week, you can skip 1 more day");
  });
  it("does not offer today once today is done", () => {
    expect(daysToSpare({ ...week, today: "2026-12-25", completions: ["2026-12-21", "2026-12-22", "2026-12-25"] }).spare).toBe(0);
  });
  it("starts fresh on Monday", () => {
    expect(daysToSpare({ ...week, today: "2026-12-28", completions: ["2026-12-26", "2026-12-27"] })).toMatchObject({ done: 0, spare: 2 });
  });
  it("says when the goal is out of reach", () => {
    const value = daysToSpare({ ...week, today: "2026-12-26", completions: ["2026-12-21"] });
    expect(value).toMatchObject({ spare: -1, short: 2 });
    expect(describeSpare(value)).toBe("1 of 5 this week, 2 short even if you do every day left");
  });
  it("respects a minimum gap, including one that began last week", () => {
    // Twice a week, two days apart: from Thursday the latest pair is Friday and Sunday.
    expect(daysToSpare({ target: 2, windowDays: 7, minGapDays: 2, today: "2026-12-24", completions: [] }).spare).toBe(1);
    expect(daysToSpare({ target: 3, windowDays: 7, minGapDays: 3, today: "2026-12-21", completions: ["2026-12-20"] })).toMatchObject({ spare: -1, short: 1 });
  });
  it("only counts allowed weekdays", () => {
    expect(daysToSpare({ target: 2, windowDays: 7, allowedWeekdays: ["MO", "WE", "FR"], today: "2026-12-21", completions: [] }).spare).toBe(1);
  });
  it("uses the last N days for longer goals", () => {
    const value = daysToSpare({ target: 2, windowDays: 30, today: "2026-12-25", completions: ["2026-12-01", "2026-12-10"] });
    expect(value).toMatchObject({ period: "window", spare: 6 });
    expect(describeSpare(value)).toBe("2 of 2 in 30 days, nothing needed for 6 days");
  });
});
