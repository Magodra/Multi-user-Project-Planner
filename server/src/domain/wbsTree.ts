/**
 * One WBS as a tree of nodes (pure logic, no I/O): its summary elements and
 * every work package of the project, each at its placement in that WBS.
 */
import type { UUID, WBSElement, WBSNode, WBSPlacement } from "@planning/shared";
import { ValidationError } from "./errors.js";

/** Max depth of a WBS, a safety limit. */
export const MAX_WBS_DEPTH = 20;

/**
 * The nodes of WBS `wbsProjectId`, in WBS order. A work package without a stored placement
 * there is standalone at the top level (placementVersion 0), numbered after
 * the top-level codes in use, in creation order.
 */
export function buildNodes(
  wbsProjectId: UUID,
  elements: WBSElement[],
  placements: WBSPlacement[],
): WBSNode[] {
  const placed = new Map(placements.map((p) => [p.elementId, p]));
  const nodes: WBSNode[] = [];
  const unplaced: WBSElement[] = [];
  for (const e of elements) {
    const p = placed.get(e.id);
    if (p) nodes.push(toNode(e, p));
    else if (e.isWorkPackage) unplaced.push(e);
  }
  for (const e of byCreation(unplaced)) {
    const code = nextCode(nodes, null);
    nodes.push({
      ...content(e),
      wbsProjectId,
      placementVersion: 0,
      parentId: null,
      code,
      calculatedWBSCode: code,
      sortOrder: nextSortOrder(nodes, null),
    });
  }
  // In WBS order: 1, 1.1, 1.2, 2, 10.
  return nodes.sort((a, b) => compareCodes(a.calculatedWBSCode, b.calculatedWBSCode));
}

/** Compares full codes part by part, numbers numerically ("1.10" after "1.9"). */
export function compareCodes(a: string, b: string): number {
  const pa = a.split(".");
  const pb = b.split(".");
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const c = pa[i]!.localeCompare(pb[i]!, undefined, { numeric: true });
    if (c !== 0) return c;
  }
  return pa.length - pb.length;
}

/** An element at its placement. */
export function toNode(element: WBSElement, placement: WBSPlacement): WBSNode {
  return {
    ...content(element),
    wbsProjectId: placement.wbsProjectId,
    placementVersion: placement.version,
    parentId: placement.parentId,
    code: placement.code,
    calculatedWBSCode: placement.calculatedWBSCode,
    sortOrder: placement.sortOrder,
  };
}

function content(e: WBSElement) {
  return {
    id: e.id,
    projectId: e.projectId,
    title: e.title,
    description: e.description ?? "",
    isWorkPackage: e.isWorkPackage,
    version: e.version,
  };
}

export function byCreation<T extends { createdAt: string; id: string }>(list: T[]): T[] {
  return [...list].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

type Placed = Pick<WBSNode, "id" | "parentId" | "code" | "sortOrder">;

/** The next numeric code under `parentId`: one above the highest number in use. */
export function nextCode(nodes: Placed[], parentId: UUID | null): string {
  const numbers = nodes
    .filter((n) => n.parentId === parentId)
    .map((n) => Number.parseInt(n.code, 10))
    .filter((n) => Number.isFinite(n));
  return String(Math.max(0, ...numbers) + 1);
}

/** A sortOrder after every node under `parentId`. */
export function nextSortOrder(nodes: Placed[], parentId: UUID | null): number {
  return Math.max(0, ...nodes.filter((n) => n.parentId === parentId).map((n) => n.sortOrder)) + 1;
}

/** The full code of a node with `code` under `parentId`: "1.2" + "." + code. */
export function fullCode(
  nodes: Pick<WBSNode, "id" | "calculatedWBSCode">[],
  parentId: UUID | null,
  code: string,
): string {
  const parent = parentId ? nodes.find((n) => n.id === parentId) : undefined;
  return parent ? `${parent.calculatedWBSCode}.${code}` : code;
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

/** Throws if another node under `parentId` has `code`. */
export function assertCodeFree(
  nodes: Placed[],
  parentId: UUID | null,
  code: string,
  nodeId: UUID | null,
): void {
  if (nodes.some((n) => n.parentId === parentId && n.id !== nodeId && n.code === code))
    throw new ValidationError(`Code '${code}' is already used at this level of the WBS`);
}
