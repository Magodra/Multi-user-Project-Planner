import { describe, expect, it } from "vitest";
import type { WBSElement, WBSPlacement } from "@planning/shared";
import { assertParent, buildNodes, descendants, siblingsWith } from "./wbsTree.js";

const element = (id: string, isWorkPackage: boolean, createdAt = "2026-01-01") =>
  ({ id, title: id, isWorkPackage, createdAt, version: 1, projectId: "p" }) as WBSElement;
const placement = (elementId: string, parentId: string | null, sortOrder: number, code?: string) =>
  ({ elementId, parentId, sortOrder, code, version: 3, wbsProjectId: "w" }) as WBSPlacement;

describe("buildNodes", () => {
  it("codes the elements by their place, unplaced work packages last at the top level", () => {
    const nodes = buildNodes(
      "w",
      [
        element("b", true),
        element("a", true),
        element("late", true, "2026-03-01"),
        element("early", true, "2026-02-01"),
        element("orphan", false),
        element("s", false),
        element("first", true),
      ],
      // Gaps in the order do not show in the codes.
      [
        placement("s", null, 5),
        placement("first", null, 2),
        placement("a", "s", 3),
        placement("b", "s", 8),
      ],
    );
    expect(
      nodes.map((n) => [n.id, n.parentId, n.calculatedWBSCode, n.sortOrder, n.placementVersion]),
    ).toEqual([
      ["first", null, "1", 1, 3],
      ["s", null, "2", 2, 3],
      ["a", "s", "2.1", 1, 3],
      ["b", "s", "2.2", 2, 3],
      ["early", null, "3", 3, 0],
      ["late", null, "4", 4, 0],
    ]);
  });

  it("orders older data with equal sortOrder by the code users set then", () => {
    const nodes = buildNodes(
      "w",
      [element("x", true), element("y", true)],
      [placement("x", null, 0, "10"), placement("y", null, 0, "9")],
    );
    expect(nodes.map((n) => [n.id, n.calculatedWBSCode])).toEqual([
      ["y", "1"],
      ["x", "2"],
    ]);
  });
});

describe("tree rules", () => {
  const nodes = buildNodes(
    "w",
    [element("s", false), element("t", false), element("a", true), element("b", true)],
    [
      placement("s", null, 1),
      placement("t", "s", 1),
      placement("a", "t", 1),
      placement("b", "t", 2),
    ],
  );

  it("allows only summary elements as parents, never below the element itself", () => {
    expect(() => assertParent(nodes, "t", "a")).not.toThrow();
    expect(() => assertParent(nodes, "a", null)).toThrow(/only summary elements/);
    expect(() => assertParent(nodes, "t", "s")).toThrow(/under itself/);
    expect(() => assertParent(nodes, "x", null)).toThrow(/not in this WBS/);
  });

  it("finds sub-elements, and the sibling order with an element at a place", () => {
    expect(descendants(nodes, "s").map((n) => n.id)).toEqual(["t", "a", "b"]);
    expect(siblingsWith(nodes, "t", "new")).toEqual(["a", "b", "new"]);
    expect(siblingsWith(nodes, "t", "new", 1)).toEqual(["new", "a", "b"]);
    expect(siblingsWith(nodes, "t", "a", 2)).toEqual(["b", "a"]);
    expect(siblingsWith(nodes, "t", "a", 99)).toEqual(["b", "a"]);
  });
});
