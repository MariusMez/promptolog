import { describe, expect, it } from "vitest";
import {
  axisTicks,
  calendarWeeks,
  countByDay,
  countByHour,
  countByWeekday,
  dayKey,
  heatLevel,
  sessionsOf,
  spanLabel,
  writtenPrompts,
} from "../src/lib/activity";
import type { Prompt } from "../src/lib/types";

let n = 0;
/** A prompt first written at the given local time. */
const at = (year: number, month: number, day: number, hours: number, minutes: number, more: Partial<Prompt> = {}): Prompt => {
  const created = new Date(year, month - 1, day, hours, minutes).toISOString();
  const fileName = `p${++n}.txt`;
  return { uid: `u${n}`, id: `Inbox/${fileName}`, project: "Inbox", fileName, body: "Un prompt", created, imported: false, updated: created, usedAt: null, ...more };
};

describe("activity", () => {
  // Wednesday 11 November 2026 and the days before it.
  const morning = [at(2026, 11, 10, 9, 0), at(2026, 11, 10, 9, 40), at(2026, 11, 10, 10, 35)];
  const afternoon = [at(2026, 11, 10, 14, 0)];
  const late = [at(2026, 11, 10, 23, 50), at(2026, 11, 11, 0, 20)];
  const all = [...late, ...afternoon, ...morning];

  it("keeps the prompts whose writing date is known, oldest first", () => {
    const imported = at(2026, 11, 9, 8, 0, { imported: true });
    const broken = at(2026, 11, 9, 8, 0, { created: "pas une date" });
    expect(writtenPrompts([...all, imported, broken])).toEqual([...morning, ...afternoon, ...late]);
    // A prompt typed in another tool was brought in with its own date: it counts.
    const typedElsewhere = at(2026, 11, 9, 8, 0, { source: "claude-code", sourceId: "claude-code:aaaaaaaa:1" });
    expect(writtenPrompts([...all, typedElsewhere])[0]).toBe(typedElsewhere);
  });

  it("cuts the prompts into sessions where an hour passes without a new one", () => {
    const sessions = sessionsOf(writtenPrompts(all));
    expect(sessions.map((s) => s.prompts)).toEqual([morning, afternoon, late]);
    expect(sessions[0].end - sessions[0].start).toBe(95 * 60_000);
    expect(sessions[1].end).toBe(sessions[1].start);
    // 9:00 and 10:00 are exactly an hour apart: two sessions; a wider gap joins them.
    const hourApart = writtenPrompts([at(2026, 11, 2, 9, 0), at(2026, 11, 2, 10, 0)]);
    expect(sessionsOf(hourApart)).toHaveLength(2);
    expect(sessionsOf(hourApart, 61)).toHaveLength(1);
  });

  it("writes the length of a session", () => {
    const from = new Date(2026, 10, 10, 16, 15, 50).getTime();
    const span = (minutes: number, seconds = 0) => spanLabel(from, from + minutes * 60_000 + seconds * 1000);
    expect(span(0)).toBe("");
    expect(span(0, 5)).toBe("1 min");
    expect(span(42, 20)).toBe("43 min"); // 16:15:50 to 16:58:10 reads as 16:15 – 16:58
    expect(span(65)).toBe("1 h 05");
    expect(span(120)).toBe("2 h");
  });

  it("counts by day, by hour and by weekday in local time", () => {
    const written = writtenPrompts(all);
    expect([...countByDay(written)]).toEqual([
      ["2026-11-10", 5],
      ["2026-11-11", 1],
    ]);
    const hours = countByHour(written);
    expect([hours[0], hours[9], hours[10], hours[14], hours[23]]).toEqual([1, 2, 1, 1, 1]);
    expect(hours.reduce((a, b) => a + b)).toBe(6);
    expect(countByWeekday(written)).toEqual([0, 5, 1, 0, 0, 0, 0]); // Tuesday, Wednesday
  });

  it("lays the last weeks out as Monday-first columns that stop today", () => {
    const today = new Date(2026, 10, 11, 15, 24); // a Wednesday
    const weeks = calendarWeeks(countByDay(writtenPrompts(all)), 3, today);
    expect(weeks.map((w) => w.map((d) => d.key))).toEqual([
      ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"],
      ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08"],
      ["2026-11-09", "2026-11-10", "2026-11-11"],
    ]);
    expect(weeks[2].map((d) => d.count)).toEqual([0, 5, 1]);
    expect(dayKey(weeks[0][0].date)).toBe("2026-10-26");
    // The weeks around the spring clock change still have seven different days each.
    const spring = calendarWeeks(new Map(), 3, new Date(2026, 3, 5, 12, 0)).flat();
    expect(new Set(spring.map((d) => d.key)).size).toBe(21);
  });

  it("shades a day in proportion to the busiest one", () => {
    expect([0, 1, 3, 6, 9, 12].map((count) => heatLevel(count, 12))).toEqual([0, 1, 1, 2, 3, 4]);
    expect(heatLevel(1, 1)).toBe(4);
    expect(heatLevel(0, 0)).toBe(0);
  });

  it("picks round axis values", () => {
    expect(axisTicks(0)).toEqual([0, 1]);
    expect(axisTicks(3)).toEqual([0, 1, 2, 3]);
    expect(axisTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(axisTicks(12)).toEqual([0, 5, 10, 15]);
    expect(axisTicks(40)).toEqual([0, 10, 20, 30, 40]);
    expect(axisTicks(230)).toEqual([0, 100, 200, 300]);
  });
});
