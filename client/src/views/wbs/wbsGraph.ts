/**
 * A WBS as ar-graph-view data, plus the tree rules the WBS panel needs
 * (sibling order, next free code, indent/outdent targets). Library-neutral
 * apart from the graph data format; no I/O.
 */
import type { EdgeData, GraphData, NodeData } from "ar-graph-view";
import {
  type WBSDependency,
  type WBSNode,
  type WBSProject,
  dependencyLabel,
} from "@planning/shared";

/** The graph node standing for the WBS project itself (the tree's root). */
export const rootNodeId = (wbs: WBSProject) => `wbs:${wbs.id}`;

/** Children of `parentId` (null = top level) in sibling order. */
export function childrenOf(elements: WBSNode[], parentId: string | null): WBSNode[] {
  return elements
    .filter((e) => (e.parentId ?? null) === parentId)
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || a.code.localeCompare(b.code, undefined, { numeric: true }),
    );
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

/** The full WBS code, in each node's upper left corner. */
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
 */
export function toGraphData(
  wbs: WBSProject,
  elements: WBSNode[],
  dependencies: WBSDependency[] = [],
  showDependencies = true,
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
        code: e.calculatedWBSCode,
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
      reparent: true,
      selection: true,
      fit: true,
    },
    templates: { wbs_menu: NODE_MENU_TEMPLATE },
    nodes,
  };
}

/** The next numeric code among a parent's children: one above the highest number in use. */
export function nextCode(elements: WBSNode[], parentId: string | null): string {
  const numbers = childrenOf(elements, parentId)
    .map((e) => Number.parseInt(e.code, 10))
    .filter((n) => Number.isFinite(n));
  return String(Math.max(0, ...numbers) + 1);
}

/** A sortOrder after every child of `parentId`. */
export function nextSortOrder(elements: WBSNode[], parentId: string | null): number {
  return Math.max(0, ...childrenOf(elements, parentId).map((e) => e.sortOrder)) + 1;
}

/** The sibling above (`-1`) or below (`1`) an element, if any. */
export function neighbour(elements: WBSNode[], element: WBSNode, step: -1 | 1): WBSNode | null {
  const siblings = childrenOf(elements, element.parentId ?? null);
  return siblings[siblings.findIndex((e) => e.id === element.id) + step] ?? null;
}

/**
 * Indent: the element becomes the last child of the sibling above it, which
 * must be a summary element (work packages have no sub-elements). Empty otherwise.
 */
export function indent(elements: WBSNode[], element: WBSNode): Placement[] {
  const above = neighbour(elements, element, -1);
  return above && !above.isWorkPackage
    ? placeAt(elements, element, above.id, Number.MAX_SAFE_INTEGER)
    : [];
}

/** The node's tooltip: its kind (work packages are in every WBS) and description. */
function tooltipOf(e: WBSNode): string {
  const kind = e.isWorkPackage ? "Work package (in every WBS)" : "Summary element (this WBS)";
  return e.description ? `${kind}\n${e.description}` : kind;
}

/** Outdent: the element moves one level up, right after its old parent. Empty at the top level. */
export function outdent(elements: WBSNode[], element: WBSNode): Placement[] {
  const parent = elements.find((e) => e.id === element.parentId);
  if (!parent) return [];
  const grandparentId = parent.parentId ?? null;
  const index = childrenOf(elements, grandparentId).findIndex((e) => e.id === parent.id);
  return placeAt(elements, element, grandparentId, index + 1);
}

/** A change of one element's place: its new parent and sortOrder, and a new code if its own is taken there. */
export interface Placement {
  element: WBSNode;
  parentId: string | null;
  sortOrder: number;
  code?: string;
}

/**
 * Put `element` at `index` among the children of `parentId` and number them
 * 1, 2, 3… (siblings may share a sortOrder, e.g. 0 for older data). Returns
 * only the elements whose parent or sortOrder changes.
 */
export function placeAt(
  elements: WBSNode[],
  element: WBSNode,
  parentId: string | null,
  index: number,
): Placement[] {
  const siblings = childrenOf(elements, parentId).filter((e) => e.id !== element.id);
  // Codes are unique among siblings: a moved element whose code is taken gets the next free one.
  const code =
    (element.parentId ?? null) !== parentId && siblings.some((e) => e.code === element.code)
      ? nextCode(siblings, parentId)
      : undefined;
  siblings.splice(Math.max(0, Math.min(index, siblings.length)), 0, element);
  return siblings
    .map((e, i): Placement => ({
      element: e,
      parentId,
      sortOrder: i + 1,
      ...(e.id === element.id && code ? { code } : {}),
    }))
    .filter(
      (p) =>
        p.sortOrder !== p.element.sortOrder ||
        (p.element.parentId ?? null) !== parentId ||
        p.code !== undefined,
    );
}

/**
 * A node dragged onto another in the WBS graph. On a summary element, or on
 * the WBS itself (`targetId` null), it becomes the last sub-element; on a
 * work package, which has no sub-elements, it goes right after it, under the
 * same parent. Empty if nothing changes or the target is unknown.
 */
export function dropOn(
  elements: WBSNode[],
  element: WBSNode,
  targetId: string | null,
): Placement[] {
  if (targetId === element.id) return [];
  const target = targetId === null ? null : elements.find((e) => e.id === targetId);
  if (target === undefined) return [];
  if (!target?.isWorkPackage)
    return placeAt(elements, element, target?.id ?? null, Number.MAX_SAFE_INTEGER);
  const parentId = target.parentId ?? null;
  const index = childrenOf(elements, parentId)
    .filter((e) => e.id !== element.id)
    .findIndex((e) => e.id === target.id);
  return placeAt(elements, element, parentId, index + 1);
}

/** Move one place up (-1) or down (1) among the siblings; empty at either end. */
export function moveInOrder(elements: WBSNode[], element: WBSNode, step: -1 | 1): Placement[] {
  const parentId = element.parentId ?? null;
  const index = childrenOf(elements, parentId).findIndex((e) => e.id === element.id);
  if (!neighbour(elements, element, step)) return [];
  return placeAt(elements, element, parentId, index + step);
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
      code: e.calculatedWBSCode,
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
