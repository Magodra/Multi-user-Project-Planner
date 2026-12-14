/** Geometry of the graphs of a number over time (metric widgets and reports). */
import type { MetricPoint } from "../api.js";
import type { MetricRange } from "../types.js";
import {
  addCalendarUnits,
  calendarDaysBetween,
  fromDateInputValue,
  toDateInputValue,
} from "../time/index.js";

/** "YYYY-MM-DD" a number of days after another. */
export const addDays = (date: string, days: number): string =>
  toDateInputValue(addCalendarUnits(fromDateInputValue(date), days, "days"));

const daysBetween = (a: string, b: string): number =>
  Math.round(calendarDaysBetween(fromDateInputValue(a), fromDateInputValue(b)));

const RANGE_DAYS = { month: 30, quarter: 91, year: 365 };

export interface Series {
  /** First day shown; day 0. */
  start: string;
  /** Days from the first day to today: the width of the graph. */
  days: number;
  /** Steps: the number from this day on. The first is at day 0. */
  steps: { day: number; count: number }[];
}

/**
 * The history in a range up to today. "all" starts the day before the first
 * change. `from`: the start of another series to share, so that a second line
 * (e.g. the completed ones) is drawn on the same days.
 */
export function seriesOf(
  history: MetricPoint[],
  range: MetricRange,
  today: string,
  from?: string,
): Series {
  const first = history[0]?.date ?? today;
  const start =
    from ??
    (range === "all"
      ? addDays(first < today ? first : today, -1)
      : addDays(today, -RANGE_DAYS[range]));
  const before = history.filter((p) => p.date <= start).at(-1)?.count ?? 0;
  return {
    start,
    days: daysBetween(start, today),
    steps: [
      { day: 0, count: before },
      ...history
        .filter((p) => p.date > start && p.date <= today)
        .map((p) => ({ day: daysBetween(start, p.date), count: p.count })),
    ],
  };
}

export const countAt = (series: Series, day: number): number =>
  series.steps.filter((s) => s.day <= day).at(-1)?.count ?? 0;

/** Round axis values from 0 to at least `max`: whole numbers, at most five. */
export function axisTicks(max: number): number[] {
  const top = Math.max(1, max);
  let power = 1;
  let step: number | undefined;
  while (step === undefined) {
    step = [1, 2, 5].map((m) => m * power).find((s) => Math.ceil(top / s) <= 4);
    power *= 10;
  }
  const size = step;
  return Array.from({ length: Math.ceil(top / size) + 1 }, (_, i) => i * size);
}
