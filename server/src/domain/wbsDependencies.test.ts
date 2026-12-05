import { describe, expect, it } from "vitest";
import {
  type TreeNode,
  assertMoveKeepsDependencies,
  assertWBSDependency,
} from "./wbsDependencies.js";

const el = (id: string, parentId: string | null = null) =>
  ({ id, parentId, title: id.toUpperCase() }) satisfies TreeNode;
// a ─┬─ a1
//    └─ a2
// b
// c
const elements = [el("a"), el("a1", "a"), el("a2", "a"), el("b"), el("c")];
const dep = (fromElementId: string, toElementId: string) => ({ fromElementId, toElementId });

describe("assertWBSDependency", () => {
  it("allows links between elements of different branches, also summaries", () => {
    expect(() => assertWBSDependency(elements, [], "a1", "b")).not.toThrow();
    expect(() => assertWBSDependency(elements, [], "a", "b")).not.toThrow();
    expect(() => assertWBSDependency(elements, [], "a1", "a2")).not.toThrow();
  });

  it("refuses a link to itself or to an element outside the WBS", () => {
    expect(() => assertWBSDependency(elements, [], "b", "b")).toThrow(/itself/);
    expect(() => assertWBSDependency(elements, [], "b", "x")).toThrow(/in this WBS/);
  });

  it("refuses a link between an element and its own summary or sub-elements", () => {
    expect(() => assertWBSDependency(elements, [], "a", "a1")).toThrow(/same branch/);
    expect(() => assertWBSDependency(elements, [], "a2", "a")).toThrow(/same branch/);
  });

  it("refuses a duplicate and a loop", () => {
    expect(() => assertWBSDependency(elements, [dep("b", "c")], "b", "c")).toThrow(/already/);
    expect(() => assertWBSDependency(elements, [dep("b", "c"), dep("c", "a")], "a", "b")).toThrow(
      /loop/,
    );
  });
});

describe("assertMoveKeepsDependencies", () => {
  it("refuses a move that puts linked elements in one branch", () => {
    const moved = elements.map((e) => (e.id === "b" ? el("b", "a1") : e));
    expect(() => assertMoveKeepsDependencies(moved, [dep("a2", "b")])).not.toThrow();
    expect(() => assertMoveKeepsDependencies(moved, [dep("a1", "b")])).toThrow(/same branch/);
    expect(() => assertMoveKeepsDependencies(moved, [dep("b", "a")])).toThrow(/same branch/);
  });
});
