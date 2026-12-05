import { describe, expect, it } from "vitest";
import type { WBSDependency, WBSNode, WBSProject } from "@planning/shared";
import {
  DEPENDENCY_LAYER,
  dropOn,
  indent,
  moveInOrder,
  networkGraphData,
  nextCode,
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
    code,
    sortOrder,
    title: `T${id}`,
    description: "",
    calculatedWBSCode: code,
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
  const tree = [el("a", null, "1"), el("b", null, "2"), el("c", null, "3"), el("a1", "a", "1")];

  it("numbers siblings when moving, also when they share a sortOrder", () => {
    const changes = moveInOrder(tree, tree[2]!, -1);
    expect(changes.map((p) => [p.element.id, p.sortOrder])).toEqual([
      ["a", 1],
      ["c", 2],
      ["b", 3],
    ]);
    expect(moveInOrder(tree, tree[0]!, -1)).toEqual([]);
  });

  it("indents as the last child of the sibling above", () => {
    const changes = indent(tree, tree[1]!);
    expect(changes).toEqual([
      expect.objectContaining({ element: tree[3], parentId: "a", sortOrder: 1 }),
      expect.objectContaining({ element: tree[1], parentId: "a", sortOrder: 2 }),
    ]);
    expect(indent(tree, tree[0]!)).toEqual([]);
    // Never under a work package: only summary elements have sub-elements.
    expect(indent(tree, tree[2]!)).toEqual([]);
  });

  it("takes the kind from the element, not from its children", () => {
    const data = toGraphData(wbs, [el("a", null, "1"), el("b", null, "2")]);
    expect(data.nodes.map((n) => n.kind)).toEqual(["root", "container", "package"]);
  });

  it("outdents to right after the old parent, with a free code there", () => {
    const changes = outdent(tree, tree[3]!);
    const placed = changes.find((p) => p.element.id === "a1")!;
    expect(placed).toMatchObject({ parentId: null, sortOrder: 2, code: "4" });
    expect(outdent(tree, tree[0]!)).toEqual([]);
  });

  it("drops onto a summary element as its last child, onto a work package right after it", () => {
    const [a, b, c, a1] = tree as [WBSNode, WBSNode, WBSNode, WBSNode];
    const placeOf = (placements: ReturnType<typeof dropOn>) =>
      placements.map((p) => [p.element.id, p.parentId, p.sortOrder, p.code]);
    // c is coded 3 at the top level; under a, code 3 is free, so it keeps it.
    expect(placeOf(dropOn(tree, c, "a"))).toEqual([
      ["a1", "a", 1, undefined],
      ["c", "a", 2, undefined],
    ]);
    expect(placeOf(dropOn(tree, c, "a1"))).toEqual(placeOf(dropOn(tree, c, "a")));
    // Onto a work package under the same parent, it is a reorder: b right after c.
    expect(dropOn(tree, b, "c").map((p) => [p.element.id, p.sortOrder])).toEqual([
      ["a", 1],
      ["c", 2],
      ["b", 3],
    ]);
    // On the WBS itself: the last top-level element, with a free code.
    expect(dropOn(tree, a1, null).find((p) => p.element === a1)).toMatchObject({
      parentId: null,
      sortOrder: 4,
      code: "4",
    });
    expect(dropOn(tree, a, "a")).toEqual([]);
    expect(dropOn(tree, a, "unknown")).toEqual([]);
  });

  it("suggests the next numeric code", () => {
    expect(nextCode(tree, null)).toBe("4");
    expect(nextCode(tree, "b")).toBe("1");
  });
});
