import { describe, expect, it } from "vitest";
import type { WBSDependency, WBSNode, WBSProject } from "@planning/shared";
import {
  DEPENDENCY_LAYER,
  dropOn,
  indent,
  moveInOrder,
  networkGraphData,
  outdent,
  rootNodeId,
  toGraphData,
} from "./wbsGraph";

const wbs = { id: "w", name: "Delivery", projectNumber: 3 } as WBSProject;
/** "a" is a summary element; the others are work packages (the kind is explicit). */
const el = (id: string, parentId: string | null, code: string, sortOrder = 0): WBSNode =>
  ({
    id,
    wbsProjectId: "w",
    isWorkPackage: id !== "a",
    placementVersion: 1,
    parentId,
    sortOrder,
    title: `T${id}`,
    description: "",
    calculatedWBSCode: code,
    masterWBSCode: null,
    version: 1,
  }) as WBSNode;

describe("toGraphData", () => {
  it("puts the WBS project on top and its elements below, in sibling order", () => {
    const data = toGraphData(wbs, [
      el("b", null, "2", 2),
      el("a", null, "1", 1),
      el("c", "a", "1"),
    ]);
    expect(data.view?.layout).toBe("wbs");
    expect(data.nodes.map((n) => [n.id, n.parent, n.kind])).toEqual([
      [rootNodeId(wbs), undefined, "root"],
      ["a", rootNodeId(wbs), "container"],
      ["c", "a", "package"],
      ["b", rootNodeId(wbs), "package"],
    ]);
  });

  it("lets elements be dragged onto each other only when editable", () => {
    expect(toGraphData(wbs, [], []).view?.reparent).toBe(true);
    expect(toGraphData(wbs, [], [], true, false).view?.reparent).toBe(false);
  });

  it("shows a work package's master WBS code in brackets", () => {
    const data = toGraphData(wbs, [
      el("a", null, "1", 1),
      { ...el("b", null, "2", 2), masterWBSCode: "1.3" },
    ]);
    expect(data.nodes.map((n) => n.code)).toEqual(["3", "1", "2 (1.3)"]);
  });
});

const dep = (id: string, from: string, to: string, lagValue = 0) =>
  ({
    id,
    fromElementId: from,
    toElementId: to,
    linkType: "FS",
    lagValue,
    lagUnit: "d",
  }) as WBSDependency;

describe("dependencies in the graphs", () => {
  const elements = [el("a", null, "1", 1), el("c", "a", "1"), el("b", null, "2", 2)];
  const deps = [dep("d1", "c", "b", 2), dep("d2", "a", "b")];

  it("draws dependencies as a layer of the WBS graph that can be hidden", () => {
    const shown = toGraphData(wbs, elements, deps, true);
    expect(shown.link_layers?.[DEPENDENCY_LAYER]?.visible).toBe(true);
    expect(shown.edges?.map((e) => [e.from, e.to, e.text, e.layer])).toEqual([
      ["c", "b", "FS+2d", DEPENDENCY_LAYER],
      ["a", "b", "FS", DEPENDENCY_LAYER],
    ]);
    expect(toGraphData(wbs, elements, deps, false).link_layers?.[DEPENDENCY_LAYER]?.visible).toBe(
      false,
    );
  });

  it("shows work packages and linked summary elements in an activity network", () => {
    expect(networkGraphData(elements, [dep("d1", "c", "b")]).nodes.map((n) => n.id)).toEqual([
      "c",
      "b",
    ]);
    const data = networkGraphData(elements, deps);
    expect(data.nodes.map((n) => [n.id, n.kind])).toEqual([
      ["a", "container"],
      ["c", "package"],
      ["b", "package"],
    ]);
    expect(data.edges).toHaveLength(2);
  });
});

describe("tree changes", () => {
  const tree = [
    el("a", null, "1", 1),
    el("b", null, "2", 2),
    el("c", null, "3", 3),
    el("a1", "a", "1.1", 1),
  ];
  const [a, b, c, a1] = tree as [WBSNode, WBSNode, WBSNode, WBSNode];

  it("moves one place among the siblings", () => {
    expect(moveInOrder(tree, c, -1)).toEqual({ parentId: null, sortOrder: 2 });
    expect(moveInOrder(tree, a, 1)).toEqual({ parentId: null, sortOrder: 2 });
    expect(moveInOrder(tree, a, -1)).toBeNull();
    expect(moveInOrder(tree, a1, 1)).toBeNull();
  });

  it("indents as the last child of the sibling above, if that is a summary element", () => {
    expect(indent(tree, b)).toEqual({ parentId: "a", sortOrder: 2 });
    expect(indent(tree, a)).toBeNull();
    expect(indent(tree, c)).toBeNull();
  });

  it("takes the kind from the element, not from its children", () => {
    const data = toGraphData(wbs, [el("a", null, "1", 1), el("b", null, "2", 2)]);
    expect(data.nodes.map((n) => n.kind)).toEqual(["root", "container", "package"]);
  });

  it("outdents to right after the old parent", () => {
    expect(outdent(tree, a1)).toEqual({ parentId: null, sortOrder: 2 });
    expect(outdent(tree, a)).toBeNull();
  });

  it("drops onto a summary element as its last child, onto a work package right after it", () => {
    expect(dropOn(tree, c, "a")).toEqual({ parentId: "a", sortOrder: 2 });
    expect(dropOn(tree, c, "a1")).toEqual({ parentId: "a", sortOrder: 2 });
    // Onto a work package under the same parent, it is a reorder: b right after c.
    expect(dropOn(tree, b, "c")).toEqual({ parentId: null, sortOrder: 3 });
    // On the WBS itself: the last top-level element.
    expect(dropOn(tree, a1, null)).toEqual({ parentId: null, sortOrder: 4 });
    // Already there, onto itself, or unknown.
    expect(dropOn(tree, c, "b")).toBeNull();
    expect(dropOn(tree, a1, "a")).toBeNull();
    expect(dropOn(tree, a, "a")).toBeNull();
    expect(dropOn(tree, a, "unknown")).toBeNull();
  });
});
