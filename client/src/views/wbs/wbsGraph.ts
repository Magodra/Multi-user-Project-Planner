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
  type WorkPackageUsage,
  dependencyLabel,
  progressText,
  wbsCodeText,
  wbsProgress,
} from "@planning/shared";

/** The graph node standing for the WBS project itself (the tree's root). */
export const rootNodeId = (wbs: WBSProject) => `wbs:${wbs.id}`;

/** Children of `parentId` (null = top level) in sibling order. */
export function childrenOf(elements: WBSNode[], parentId: string | null): WBSNode[] {
  return elements
    .filter((e) => (e.parentId ?? null) === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

/** The work packages below a summary element (null = the whole WBS), in WBS order. */
export function workPackagesUnder(elements: WBSNode[], summaryId: string | null): WBSNode[] {
  return childrenOf(elements, summaryId).flatMap((e) =>
    e.isWorkPackage ? [e] : workPackagesUnder(elements, e.id),
  );
}

/** Node body (template "wbs"): the title. Values are HTML-escaped by the library. */
export const NODE_TEMPLATE =
  '<div class="pp-wbs-node"><div class="pp-wbs-title">{{text}}</div></div>';

/** A 16×16 line icon for the usage row (drawn in currentColor, like components/icons.tsx). */
const icon = (paths: string) =>
  '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" ' +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;

/** One usage icon, highlighted (`pp-on`) when the count at `usage.<key>` is not 0. */
const usageIcon = (key: "inputs" | "outputs" | "tasks", paths: string) =>
  `<span class="pp-wbs-usage-icon pp-wbs-usage-${key}{{#usage.${key}}} pp-on{{/usage.${key}}}" ` +
  `title="{{usage.${key}Text}}">${icon(paths)}</span>`;

/**
 * A work package's usage, in its lower right label: products it uses (an arrow
 * into a box), products it produces (an arrow out of a box) and linked tasks
 * (Gantt bars). Dimmed when there are none. Only nodes with `usage` (work
 * packages) show it; for the others the label is empty and not drawn.
 */
const USAGE_ROW =
  '{{#usage}}<div class="pp-wbs-usage">' +
  usageIcon(
    "inputs",
    '<path d="M1 8h6M4.5 5.5L7 8l-2.5 2.5"/><rect x="9" y="3.5" width="5.5" height="9" rx="0.8"/>',
  ) +
  usageIcon(
    "outputs",
    '<rect x="1.5" y="3.5" width="5.5" height="9" rx="0.8"/><path d="M9 8h6M12.5 5.5L15 8l-2.5 2.5"/>',
  ) +
  usageIcon(
    "tasks",
    '<path d="M2 2v12h12"/><rect x="4" y="3.5" width="5" height="2" rx="0.5" fill="currentColor" stroke="none"/>' +
      '<rect x="7" y="7" width="5" height="2" rx="0.5" fill="currentColor" stroke="none"/>' +
      '<rect x="9.5" y="10.5" width="4" height="2" rx="0.5" fill="currentColor" stroke="none"/>',
  ) +
  "</div>{{/usage}}";

/**
 * Node body in the WBS panel (template "wbs_menu"): the title plus a menu
 * button (the WBS panel opens its menu). A button is a control to the
 * library, so pressing it neither drags nor selects the node.
 */
export const NODE_MENU_TEMPLATE =
  '<div class="pp-wbs-node"><div class="pp-wbs-title">{{text}}</div>' +
  '<button type="button" class="pp-wbs-node-menu" aria-label="Menu: {{text}}" title="Menu">⋯</button></div>';

/** Summary elements and work packages are drawn the same size (named node style). */
export const ELEMENT_STYLE = "pp_element";
const ELEMENT_SIZE = { width: 176, height: 60 };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A work package node's `usage` (see USAGE_ROW), with the icons' tooltips. */
export function usageOf(u: WorkPackageUsage) {
  return {
    inputs: u.inputProducts,
    outputs: u.outputProducts,
    tasks: u.tasks,
    inputsText: `Input products: ${count(u.inputProducts, "link", "links")}`,
    outputsText: `Output products: ${count(u.outputProducts, "link", "links")}`,
    tasksText: `Connected tasks: ${u.tasks}`,
  };
}

/** The WBS code (and a work package's master code) in each node's upper left corner, its progress in the upper right. */
export const CODE_LABELS = { top_left: "{{code}}", top_right: "{{progress}}" };

/** In the WBS graph also a work package's usage icons, in the lower right corner. */
export const WBS_LABELS = { ...CODE_LABELS, bottom_right: USAGE_ROW };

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
  /** Per work package (null: not loaded yet, no icons). */
  usage: Record<string, WorkPackageUsage> | null = null,
): GraphData {
  const root = rootNodeId(wbs);
  const nodes: NodeData[] = [
    {
      id: root,
      text: wbs.name,
      code: String(wbs.projectNumber),
      progress: progressText(wbsProgress(elements)),
      kind: "root",
    },
  ];
  // Depth first, so siblings keep their order.
  const visit = (parentId: string | null) => {
    for (const e of childrenOf(elements, parentId)) {
      const used = e.isWorkPackage ? usage?.[e.id] : undefined;
      nodes.push({
        id: e.id,
        parent: e.parentId ?? root,
        text: e.title,
        code: wbsCodeText(e),
        progress: progressText(e.progress),
        kind: e.isWorkPackage ? "package" : "container",
        style: ELEMENT_STYLE,
        tooltip: tooltipOf(e),
        ...(used && { usage: usageOf(used) }),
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
      labels: WBS_LABELS,
      labels_in_layout: true,
      // Dragging a node onto another (held there until it is marked) moves it: see dropOn.
      reparent: editable,
      selection: true,
      fit: true,
    },
    templates: { wbs_menu: NODE_MENU_TEMPLATE },
    styles: { nodes: { [ELEMENT_STYLE]: ELEMENT_SIZE } },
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
      progress: progressText(e.progress),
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
