import { describe, expect, it } from "vitest";
import type { PlanView, WBSDependency, WorkPackageTask } from "@planning/shared";
import { localTaskNumber, suggestedPredecessors } from "./taskFromWorkPackage";

const view = {
  items: [
    { id: "t1", taskNumber: 4 },
    { id: "t2", taskNumber: 7 },
  ],
  references: [{ itemId: "x1", taskNumber: 9 }],
} as unknown as PlanView;

const task = (taskId: string, planName = "Plan"): WorkPackageTask =>
  ({ taskId, planName, name: taskId }) as WorkPackageTask;
const dep = (from: string, to: string, more: Partial<WBSDependency> = {}): WBSDependency =>
  ({
    id: `${from}-${to}`,
    fromElementId: from,
    toElementId: to,
    linkType: "FS",
    ...more,
  }) as WBSDependency;

describe("localTaskNumber", () => {
  it("is the plan's own task ID, or the local ID of a used external task", () => {
    expect(localTaskNumber(view, "t2")).toBe(7);
    expect(localTaskNumber(view, "x1")).toBe(9);
    expect(localTaskNumber(view, "nope")).toBeNull();
  });
});

describe("suggestedPredecessors", () => {
  const tasksOf = new Map([
    ["a", [task("t1"), task("x1")]],
    ["b", [task("t2"), task("far", "Other plan")]],
    ["c", [task("t2")]],
  ]);

  it("turns incoming dependencies into predecessors with type and lag", () => {
    const deps = [
      dep("a", "wp"),
      dep("b", "wp", { linkType: "SS", lagValue: 2, lagUnit: "d" }),
      dep("wp", "c"), // outgoing: a successor, not a predecessor
    ];
    const s = suggestedPredecessors(view, "wp", deps, tasksOf);
    expect(s.text).toBe("4; 9; 7SS+2d");
    expect(s.elsewhere.map((t) => t.taskId)).toEqual(["far"]);
  });

  it("is empty without dependencies or tasks", () => {
    expect(suggestedPredecessors(view, "wp", [], tasksOf)).toEqual({ text: "", elsewhere: [] });
    expect(suggestedPredecessors(view, "wp", [dep("d", "wp")], tasksOf).text).toBe("");
  });

  it("lists a task once per type and lag", () => {
    const s = suggestedPredecessors(view, "wp", [dep("b", "wp"), dep("c", "wp")], tasksOf);
    expect(s.text).toBe("7");
    expect(s.elsewhere).toHaveLength(1);
  });
});
