/**
 * Writing activity over time, worked out from the moment each prompt was first written.
 * Days, hours and weekdays are those of the local time zone.
 *
 * `writtenPrompts` picks the prompts that can be counted; every other function takes its result.
 */
import { stamp } from "./text";
import type { Prompt } from "./types";

/** Prompts started less than this many minutes apart belong to the same work session. */
export const SESSION_GAP_MINUTES = 60;

/** `2026-11-11` – the local day, usable as a key and sortable as text. */
export const dayKey = (date: Date) => stamp(date).slice(0, 10);

/** Monday = 0 … Sunday = 6. */
const weekdayOf = (date: Date) => (date.getDay() + 6) % 7;

/**
 * The prompts whose writing date is known, oldest first.
 * Imported prompts are left out: their date is the day of the import.
 */
export function writtenPrompts(prompts: Prompt[]): Prompt[] {
  return prompts
    .filter((p) => !p.imported && !Number.isNaN(Date.parse(p.created)))
    .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
}

export interface Session {
  /** When its first and its last prompt were started (milliseconds since epoch). */
  start: number;
  end: number;
  /** Oldest first. */
  prompts: Prompt[];
}

/** Cut prompts (oldest first) into work sessions: runs of prompts started less than `gapMinutes` apart. */
export function sessionsOf(written: Prompt[], gapMinutes = SESSION_GAP_MINUTES): Session[] {
  const gap = gapMinutes * 60_000;
  const sessions: Session[] = [];
  for (const prompt of written) {
    const at = Date.parse(prompt.created);
    const current = sessions[sessions.length - 1];
    if (current && at - current.end < gap) {
      current.end = at;
      current.prompts.push(prompt);
    } else {
      sessions.push({ start: at, end: at, prompts: [prompt] });
    }
  }
  return sessions;
}

/**
 * "35 min", "1 h 05", "2 h" – the length of a session. Empty for a session of a single prompt.
 * Counted in whole clock minutes, so that 16:15 – 16:58 is 43 min whatever the seconds were.
 */
export function spanLabel(start: number, end: number): string {
  if (end <= start) return "";
  const minutes = Math.max(1, Math.floor(end / 60_000) - Math.floor(start / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? " " + String(rest).padStart(2, "0") : ""}`;
}

/** How many prompts were started on each day, by `dayKey`. */
export function countByDay(written: Prompt[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const prompt of written) {
    const day = dayKey(new Date(prompt.created));
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return counts;
}

/** 24 counts, one per hour of the day the prompts were started in. */
export function countByHour(written: Prompt[]): number[] {
  const counts = new Array<number>(24).fill(0);
  for (const prompt of written) counts[new Date(prompt.created).getHours()]++;
  return counts;
}

/** 7 counts, Monday first. */
export function countByWeekday(written: Prompt[]): number[] {
  const counts = new Array<number>(7).fill(0);
  for (const prompt of written) counts[weekdayOf(new Date(prompt.created))]++;
  return counts;
}

export interface CalendarDay {
  key: string;
  date: Date;
  count: number;
}

/**
 * The last `weeks` weeks as columns of days, Monday first, the current week last.
 * The days of this week that have not come yet are left out, so the last column can be shorter.
 */
export function calendarWeeks(counts: Map<string, number>, weeks: number, today = new Date()): CalendarDay[][] {
  const lastKey = dayKey(today);
  const firstMonday = today.getDate() - weekdayOf(today) - (weeks - 1) * 7;
  const columns: CalendarDay[][] = [];
  for (let week = 0; week < weeks; week++) {
    const column: CalendarDay[] = [];
    for (let day = 0; day < 7; day++) {
      // Day numbers outside the month roll over, which also keeps this right across clock changes.
      const date = new Date(today.getFullYear(), today.getMonth(), firstMonday + week * 7 + day);
      const key = dayKey(date);
      if (key <= lastKey) column.push({ key, date, count: counts.get(key) ?? 0 });
    }
    columns.push(column);
  }
  return columns;
}

/** Shade of a calendar day: 0 when empty, then 1 to 4 in proportion to the busiest day shown. */
export function heatLevel(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  return Math.max(1, Math.min(4, Math.ceil((count / max) * 4)));
}

/** Round values for the axis of a bar chart, from 0 to the first one that reaches `max`: 0, 5, 10, 15 for 12. */
export function axisTicks(max: number): number[] {
  // The step grows through 1, 2, 5, 10, 20, 50… until four of them are enough.
  let step = 1;
  for (let i = 1; max / step > 4; i++) step = [1, 2, 5][i % 3] * 10 ** Math.floor(i / 3);
  const top = Math.max(1, Math.ceil(max / step)) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= top; value += step) ticks.push(value);
  return ticks;
}
