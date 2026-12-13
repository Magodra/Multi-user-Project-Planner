/**
 * A WBS as ar-graph-view data, plus the tree rules the WBS panel needs
 * (sibling order, indent/outdent targets). Library-neutral
 * apart from the graph data format; no I/O.
 */
import type { EdgeData, GraphData, NodeData } from "ar-graph-view";
import {
  type WBSDependency,
  type WBSNode,
  type WBSProject,
  dependencyLabel,
  wbsCodeText,
} from "@planning/shared";

/** The graph node standing for the WBS project itself (the tree's root). */
export const rootNodeId = (wbs: WBSProject) => `wbs:${wbs.id}`;

/** Children of `parentId` (null = top level) in sibling order. */
export function childrenOf(elements: WBSNode[], parentId: string | null): WBSNode[] {
  return elements
    .filter((e) => (e.parentId ?? null) === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Node body (template "wbs"): the title. Values are HTML-escaped by the library. */
export const NODE_TEMPLATE =
  '<div class="pp-wbs-node"><div class="pp-wbs-title">{{text}}</div></div>';

/**
 * Node body in the WBS panel (template "wbs_menu"): the title plus a menu
 * button (the WBS panel opens its menu). A button is a control to the
 * library, so pressing it neither drags nor selects the node.
 */
export const NODE_MENU_TEMPLATE =
  '<div class="pp-wbs-node"><div class="pp-wbs-title">{{text}}</div>' +
  '<button type="button" class="pp-wbs-node-menu" aria-label="Menu: {{text}}" title="Menu">⋯</button></div>';

/** The WBS code (and a work package's master code), in each node's upper left corner. */
export const CODE_LABELS = { top_left: "{{code}}" };

export type WBSNodeKind = "root" | "container" | "package";

/** The link layer of dependencies in the WBS graph (shown on top of the breakdown). */
export const DEPENDENCY_LAYER = "dependencies";

/** Dependencies as graph edges, between elements that are shown. */
export function dependencyEdges(
  dependencies: WBSDependency[],
  shown: Set<string>,
  layer?: string,
): EdgeData[] {
  return dependencies
    .filter((d) => shown.has(d.fromElementId) && shown.has(d.toElementId))
    .map((d) => ({
      id: d.id,
      from: d.fromElementId,
      to: d.toElementId,
      text: dependencyLabel(d),
      ...(layer ? { layer } : {}),
      style: { target_arrow: "arrow" },
    }));
}

/**
 * The WBS as a top-down breakdown: the WBS project on top, its elements below,
 * and the dependencies between elements as a link layer that can be hidden.
 * `editable`: elements can be dragged onto each other.
 */
export function toGraphData(
  wbs: WBSProject,
  elements: WBSNode[],
  dependencies: WBSDependency[] = [],
  showDependencies = true,
  editable = true,
): GraphData {
  const root = rootNodeId(wbs);
  const nodes: NodeData[] = [
    { id: root, text: wbs.name, code: String(wbs.projectNumber), kind: "root" },
  ];
  // Depth first, so siblings keep their order.
  const visit = (parentId: string | null) => {
    for (const e of childrenOf(elements, parentId)) {
      nodes.push({
        id: e.id,
        parent: e.parentId ?? root,
        text: e.title,
        code: wbsCodeText(e),
        kind: e.isWorkPackage ? "package" : "container",
        tooltip: tooltipOf(e),
      });
      visit(e.id);
    }
  };
  visit(null);
  return {
    link_layers: {
      [DEPENDENCY_LAYER]: {
        text: "Dependencies",
        visible: showDependencies,
        layouts: ["hierarchy"],
        style: { dash: "dashed", routing: "curved", class: "pp-wbs-dependency" },
      },
    },
    edges: dependencyEdges(dependencies, new Set(elements.map((e) => e.id)), DEPENDENCY_LAYER),
    view: {
      layout: "wbs",
      template: "wbs_menu",
      labels: CODE_LABELS,
      labels_in_layout: true,
      // Dragging a node onto another (held there until it is marked) moves it: see dropOn.
      reparent: editable,
      selection: true,
      fit: true,
    },
    templates: { wbs_menu: NODE_MENU_TEMPLATE },
    nodes,
  };
}

/** The sibling above (`-1`) or below (`1`) an element, if any. */
export function neighbour(elements: WBSNode[], element: WBSNode, step: -1 | 1): WBSNode | null {
  const siblings = childrenOf(elements, element.parentId ?? null);
  return siblings[siblings.findIndex((e) => e.id === element.id) + step] ?? null;
}

/**
 * Indent: the element becomes the last child of the sibling above it, which
 * must be a summary element (work packages have no sub-elements). Null otherwise.
 */
export function indent(elements: WBSNode[], element: WBSNode): Placement | null {
  const above = neighbour(elements, element, -1);
  return above && !above.isWorkPackage
    ? { parentId: above.id, sortOrder: childrenOf(elements, above.id).length + 1 }
    : null;
}

/** The node's tooltip: its kind (work packages are in every WBS) and description. */
function tooltipOf(e: WBSNode): string {
  const kind = e.isWorkPackage ? "Work package (in every WBS)" : "Summary element (this WBS)";
  return e.description ? `${kind}\n${e.description}` : kind;
}

/** Outdent: the element moves one level up, right after its old parent. Null at the top level. */
export function outdent(elements: WBSNode[], element: WBSNode): Placement | null {
  const parent = elements.find((e) => e.id === element.parentId);
  return parent ? { parentId: parent.parentId ?? null, sortOrder: parent.sortOrder + 1 } : null;
}

/** A new place for an element: its parent, and its place among the siblings there (1 = first). */
export interface Placement {
  parentId: string | null;
  sortOrder: number;
}

/**
 * A node dragged onto another in the WBS graph. On a summary element, or on
 * the WBS itself (`targetId` null), it becomes the last sub-element; on a
 * work package, which has no sub-elements, it goes right after it, under the
 * same parent. Null if nothing changes or the target is unknown.
 */
export function dropOn(
  elements: WBSNode[],
  element: WBSNode,
  targetId: string | null,
): Placement | null {
  if (targetId === element.id) return null;
  const target = targetId === null ? null : elements.find((e) => e.id === targetId);
  if (target === undefined) return null;
  const parentId = target?.isWorkPackage ? (target.parentId ?? null) : (target?.id ?? null);
  // Places count the siblings without the element itself.
  const siblings = childrenOf(elements, parentId).filter((e) => e.id !== element.id);
  const after = target?.isWorkPackage
    ? siblings.findIndex((e) => e.id === target.id) + 1
    : siblings.length;
  const same = (element.parentId ?? null) === parentId && element.sortOrder === after + 1;
  return same ? null : { parentId, sortOrder: after + 1 };
}

/** Move one place up (-1) or down (1) among the siblings; null at either end. */
export function moveInOrder(elements: WBSNode[], element: WBSNode, step: -1 | 1): Placement | null {
  if (!neighbour(elements, element, step)) return null;
  return { parentId: element.parentId ?? null, sortOrder: element.sortOrder + step };
}

/**
 * An activity network: every work package of the project, plus summary
 * elements that take part in a dependency, with the dependencies as edges.
 */
export function networkGraphData(elements: WBSNode[], dependencies: WBSDependency[]): GraphData {
  const linked = new Set(dependencies.flatMap((d) => [d.fromElementId, d.toElementId]));
  const nodes: NodeData[] = [];
  for (const e of elements) {
    if (!e.isWorkPackage && !linked.has(e.id)) continue;
    nodes.push({
      id: e.id,
      text: e.title,
      code: wbsCodeText(e),
      kind: e.isWorkPackage ? "package" : "container",
      tooltip: tooltipOf(e),
    });
  }
  return {
    view: {
      layout: "activity_network",
      template: "wbs_menu",
      labels: CODE_LABELS,
      labels_in_layout: true,
      selection: true,
      fit: true,
    },
    templates: { wbs_menu: NODE_MENU_TEMPLATE },
    nodes,
    edges: dependencyEdges(dependencies, new Set(nodes.map((n) => String(n.id)))),
  };
}
