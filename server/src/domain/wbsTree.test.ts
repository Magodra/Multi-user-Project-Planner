import { describe, expect, it } from "vitest";
import type { WBSElement, WBSPlacement } from "@planning/shared";
import {
  assertCodeFree,
  assertParent,
  buildNodes,
  compareCodes,
  descendants,
  fullCode,
} from "./wbsTree.js";

const element = (id: string, isWorkPackage: boolean, createdAt = "2026-01-01") =>
  ({ id, title: id, isWorkPackage, createdAt, version: 1, projectId: "p" }) as WBSElement;
const placement = (elementId: string, parentId: string | null, code: string, full = code) =>
  ({
    elementId,
    parentId,
    code,
    calculatedWBSCode: full,
    sortOrder: 0,
    version: 3,
    wbsProjectId: "w",
  }) as WBSPlacement;

describe("buildNodes", () => {
  it("places elements, and work packages without a placement standalone after the codes in use", () => {
    const nodes = buildNodes(
      "w",
      [
        element("s", false),
        element("a", true),
        element("late", true, "2026-03-01"),
        element("early", true, "2026-02-01"),
        element("orphan", false),
      ],
      [placement("s", null, "1"), placement("a", "s", "2", "1.2")],
    );
    expect(nodes.map((n) => [n.id, n.parentId, n.calculatedWBSCode, n.placementVersion])).toEqual([
      ["s", null, "1", 3],
      ["a", "s", "1.2", 3],
      ["early", null, "2", 0],
      ["late", null, "3", 0],
    ]);
  });
});

describe("tree rules", () => {
  const nodes = buildNodes(
    "w",
    [element("s", false), element("t", false), element("a", true)],
    [placement("s", null, "1"), placement("t", "s", "1", "1.1"), placement("a", "t", "1", "1.1.1")],
  );

  it("allows only summary elements as parents, never below the element itself", () => {
    expect(() => assertParent(nodes, "t", "a")).not.toThrow();
    expect(() => assertParent(nodes, "a", null)).toThrow(/only summary elements/);
    expect(() => assertParent(nodes, "t", "s")).toThrow(/under itself/);
    expect(() => assertParent(nodes, "x", null)).toThrow(/not in this WBS/);
  });

  it("finds codes, full codes and sub-elements", () => {
    expect(() => assertCodeFree(nodes, "s", "1", null)).toThrow(/already used/);
    expect(() => assertCodeFree(nodes, "s", "1", "t")).not.toThrow();
    expect(fullCode(nodes, "t", "4")).toBe("1.1.4");
    expect(descendants(nodes, "s").map((n) => n.id)).toEqual(["t", "a"]);
  });

  it("orders full codes part by part", () => {
    expect(["10", "1.10", "2", "1.9", "1"].sort(compareCodes)).toEqual([
      "1",
      "1.9",
      "1.10",
      "2",
      "10",
    ]);
  });
});
