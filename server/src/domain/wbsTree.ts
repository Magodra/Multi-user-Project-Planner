/**
 * One WBS as a tree of nodes (pure logic, no I/O): its summary elements and
 * every work package of the project, each at its placement in that WBS.
 */
import {
  type UUID,
  type WBSElement,
  type WBSNode,
  type WBSPlacement,
  wbsProgress,
} from "@planning/shared";
import { ValidationError } from "./errors.js";

/** Max depth of a WBS, a safety limit. */
export const MAX_WBS_DEPTH = 20;

/**
 * The nodes of WBS `wbsProjectId`, in WBS order (1, 1.1, 1.2, 2). Codes follow
 * from the hierarchy: each element's place among its siblings, from the top
 * down. A work package without a stored placement there is standalone, last at
 * the top level (placementVersion 0), in creation order. `masterWBSCode` is
 * left null: it takes another WBS to know it.
 */
export function buildNodes(
  wbsProjectId: UUID,
  elements: WBSElement[],
  placements: WBSPlacement[],
): WBSNode[] {
  const placed = new Map(placements.map((p) => [p.elementId, p]));
  const shown = elements.filter((e) => e.isWorkPackage || placed.has(e.id));
  const ids = new Set(shown.map((e) => e.id));
  const children = new Map<UUID | null, WBSElement[]>();
  for (const e of byCreation(shown).sort((a, b) =>
    comparePlacements(placed.get(a.id), placed.get(b.id)),
  )) {
    const parentId = placed.get(e.id)?.parentId ?? null;
    const key = parentId && ids.has(parentId) ? parentId : null;
    children.set(key, [...(children.get(key) ?? []), e]);
  }
  const nodes: WBSNode[] = [];
  const visit = (parentId: UUID | null, prefix: string) =>
    (children.get(parentId) ?? []).forEach((e, i) => {
      const code = `${prefix}${i + 1}`;
      nodes.push({
        id: e.id,
        projectId: e.projectId,
        wbsProjectId,
        title: e.title,
        description: e.description ?? "",
        isWorkPackage: e.isWorkPackage,
        version: e.version,
        placementVersion: placed.get(e.id)?.version ?? 0,
        parentId,
        sortOrder: i + 1,
        calculatedWBSCode: code,
        masterWBSCode: null,
        progress: e.isWorkPackage ? (e.progress ?? 0) : null,
        ...(e.isWorkPackage && { resourceIds: e.resourceIds ?? [] }),
      });
      visit(e.id, `${code}.`);
    });
  visit(null, "");
  // A summary element's progress: the mean of the work packages below it.
  for (const n of nodes) if (!n.isWorkPackage) n.progress = wbsProgress(descendants(nodes, n.id));
  return nodes;
}

/** Sibling order; elements without a placement come last. */
function comparePlacements(a: WBSPlacement | undefined, b: WBSPlacement | undefined): number {
  if (!a || !b) return Number(!a) - Number(!b);
  return (
    a.sortOrder - b.sortOrder ||
    (a.code ?? "").localeCompare(b.code ?? "", undefined, { numeric: true })
  );
}

export function byCreation<T extends { createdAt: string; id: string }>(list: T[]): T[] {
  return [...list].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

/**
 * The ids of the elements under `parentId` once `id` is at place `sortOrder`
 * (1 = first) among them; without one it comes last.
 */
export function siblingsWith(
  nodes: Pick<WBSNode, "id" | "parentId">[],
  parentId: UUID | null,
  id: UUID,
  sortOrder = Infinity,
): UUID[] {
  const ids = nodes.filter((n) => n.parentId === parentId && n.id !== id).map((n) => n.id);
  ids.splice(Math.min(Math.max(sortOrder, 1) - 1, ids.length), 0, id);
  return ids;
}

/** Every node below `id`, at any depth. */
export function descendants<T extends Pick<WBSNode, "id" | "parentId">>(nodes: T[], id: UUID): T[] {
  const result: T[] = [];
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    for (const n of nodes)
      if (n.parentId === current && !result.includes(n)) {
        result.push(n);
        stack.push(n.id);
      }
  }
  return result;
}

/** Throws unless `parentId` may hold `nodeId` (null: a new node): a summary element, not below it, not too deep. */
export function assertParent(
  nodes: Pick<WBSNode, "id" | "parentId" | "isWorkPackage" | "title">[],
  parentId: UUID | null,
  nodeId: UUID | null,
): void {
  if (parentId === null) return;
  const parent = nodes.find((n) => n.id === parentId);
  if (!parent) throw new ValidationError("The parent element is not in this WBS");
  if (parent.isWorkPackage)
    throw new ValidationError(
      `'${parent.title}' is a work package: only summary elements have sub-elements`,
    );
  if (nodeId && (parentId === nodeId || descendants(nodes, nodeId).some((n) => n.id === parentId)))
    throw new ValidationError("An element cannot be placed under itself or its own sub-elements");
  let depth = 1;
  for (let p: string | null = parentId; p; p = nodes.find((n) => n.id === p)?.parentId ?? null)
    if (++depth > MAX_WBS_DEPTH)
      throw new ValidationError(`A WBS can be at most ${MAX_WBS_DEPTH} levels deep`);
}
