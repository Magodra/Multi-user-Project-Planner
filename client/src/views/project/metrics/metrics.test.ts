import { describe, expect, it } from "vitest";
import { axisTicks, countAt, moveTo, seriesOf } from "./metrics";

describe("moveTo", () => {
  it("gives the moved item the place of the other", () => {
    expect(moveTo(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveTo(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveTo(["a", "b"], 0, 2)).toEqual(["a", "b"]);
  });
});

describe("seriesOf", () => {
  const history = [
    { date: "2026-01-10", count: 2 },
    { date: "2026-03-01", count: 5 },
    { date: "2026-03-08", count: 4 },
  ];

  it("shows everything from the day before the first change", () => {
    const s = seriesOf(history, "all", "2026-03-10");
    expect(s.start).toBe("2026-01-09");
    expect(s.days).toBe(60);
    expect(s.steps.map((x) => x.count)).toEqual([0, 2, 5, 4]);
    expect(countAt(s, 0)).toBe(0);
    expect(countAt(s, 1)).toBe(2);
    expect(countAt(s, 60)).toBe(4);
  });

  it("starts a range with the number there was", () => {
    expect(seriesOf(history, "month", "2026-03-10")).toEqual({
      start: "2026-02-08",
      days: 30,
      steps: [
        { day: 0, count: 2 },
        { day: 21, count: 5 },
        { day: 28, count: 4 },
      ],
    });
  });

  it("handles an empty history and a first change today", () => {
    expect(seriesOf([], "all", "2026-03-10")).toMatchObject({ days: 1, steps: [{ count: 0 }] });
    expect(seriesOf([{ date: "2026-03-10", count: 3 }], "all", "2026-03-10").steps).toEqual([
      { day: 0, count: 0 },
      { day: 1, count: 3 },
    ]);
  });
});

describe("axisTicks", () => {
  it("uses few, round, whole numbers that cover the maximum", () => {
    expect(axisTicks(0)).toEqual([0, 1]);
    expect(axisTicks(4)).toEqual([0, 1, 2, 3, 4]);
    expect(axisTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(axisTicks(130)).toEqual([0, 50, 100, 150]);
  });
});
