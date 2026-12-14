import { describe, expect, it } from "vitest";
import type { AuditLogEntry, Product, Task, WBSElement } from "@planning/shared";
import {
  dailyCounts,
  intersectIntervals,
  productLifetimes,
  stateIntervals,
  taskLifetimes,
  workPackageLifetimes,
} from "./metrics.js";

const at = (day: number, hour = 8) =>
  `2026-03-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;
const entry = (
  day: number,
  entityType: string,
  entityId: string,
  action: string,
  details: Record<string, unknown> = {},
) => ({ createdAt: at(day), entityType, entityId, action, details }) as AuditLogEntry;
const task = (id: string, day: number) => ({ id, createdAt: at(day) }) as Task;

describe("dailyCounts", () => {
  it("gives the number at the end of each day it changed", () => {
    expect(
      dailyCounts([
        { from: at(3), to: null },
        { from: at(1), to: at(5) },
        { from: at(1, 10), to: null },
      ]),
    ).toEqual([
      { date: "2026-03-01", count: 2 },
      { date: "2026-03-03", count: 3 },
      { date: "2026-03-05", count: 2 },
    ]);
    expect(dailyCounts([])).toEqual([]);
  });

  it("leaves out items created and deleted on the same day", () => {
    expect(dailyCounts([{ from: at(2, 8), to: at(2, 9) }])).toEqual([]);
  });
});

describe("taskLifetimes", () => {
  it("adds deleted tasks from the log", () => {
    const log = [
      entry(1, "task", "a", "create"),
      entry(1, "task", "b", "create"),
      entry(2, "task", "c", "create"),
      entry(4, "task", "b", "delete"),
      entry(6, "plan", "p", "delete", { tasks: 1, taskIds: ["c"] }),
    ];
    expect(taskLifetimes([task("a", 1)], log)).toEqual([
      { from: at(1), to: null },
      { from: at(1), to: at(4) },
      { from: at(2), to: at(6) },
    ]);
  });

  it("finds the plan deletion when old entries do not list the tasks", () => {
    const log = [
      entry(1, "task", "a", "create"),
      entry(2, "plan", "other", "delete", { tasks: 3 }),
      entry(3, "task", "a", "update"),
      entry(4, "plan", "empty", "delete", { tasks: 0 }),
      entry(5, "plan", "p", "delete", { tasks: 1 }),
    ];
    expect(taskLifetimes([], log)).toEqual([{ from: at(1), to: at(5) }]);
  });
});

describe("productLifetimes", () => {
  it("adds deleted products, not their links", () => {
    const log = [
      entry(1, "product", "a", "create"),
      entry(2, "product", "b", "create"),
      entry(3, "productLink", "b", "delete"),
      entry(4, "product", "b", "delete"),
    ];
    expect(productLifetimes([{ id: "a", createdAt: at(1) } as Product], log)).toEqual([
      { from: at(1), to: null },
      { from: at(2), to: at(4) },
    ]);
  });
});

describe("workPackageLifetimes", () => {
  it("adds deleted work packages, not summary elements", () => {
    const log = [
      entry(5, "wbsElement", "b", "delete_wbs_element", { isWorkPackage: true, createdAt: at(2) }),
      entry(6, "wbsElement", "s", "delete_wbs_element", { isWorkPackage: false, createdAt: at(2) }),
    ];
    expect(workPackageLifetimes([{ id: "a", createdAt: at(1) } as WBSElement], log)).toEqual([
      { from: at(1), to: null },
      { from: at(2), to: at(5) },
    ]);
  });
});

describe("stateIntervals", () => {
  const life = { from: at(1), to: at(20) };
  it("follows the logged changes within the lifetime", () => {
    expect(
      stateIntervals(life, [
        [at(2), true],
        [at(3), true],
        [at(5), false],
        [at(8), true],
        [at(25), false],
      ]),
    ).toEqual([
      { from: at(2), to: at(5) },
      { from: at(8), to: at(20) },
    ]);
  });

  it("takes an unexplained state today to have changed at the last change", () => {
    const open = { from: at(1), to: null };
    expect(stateIntervals(open, [], { on: true, changedAt: at(4) })).toEqual([
      { from: at(4), to: null },
    ]);
    expect(stateIntervals(open, [[at(2), true]], { on: false, changedAt: at(6) })).toEqual([
      { from: at(2), to: at(6) },
    ]);
    expect(stateIntervals(open, [[at(2), true]], { on: true, changedAt: at(6) })).toEqual([
      { from: at(2), to: null },
    ]);
  });
});

describe("intersectIntervals", () => {
  it("keeps the times in both", () => {
    expect(
      intersectIntervals(
        [
          { from: at(1), to: at(5) },
          { from: at(8), to: null },
        ],
        [{ from: at(3), to: at(10) }],
      ),
    ).toEqual([
      { from: at(3), to: at(5) },
      { from: at(8), to: at(10) },
    ]);
    expect(intersectIntervals([{ from: at(1), to: at(2) }], [{ from: at(2), to: null }])).toEqual(
      [],
    );
  });
});
