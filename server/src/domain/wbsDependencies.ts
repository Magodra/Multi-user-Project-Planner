/**
 * Rules for dependencies between WBS elements (pure logic, no I/O). `nodes`
 * are the elements as placed in one WBS: its summary elements and every work
 * package of the project.
 *
 * - Both elements are shown in that WBS and are different.
 * - An element cannot depend on its own summary elements or sub-elements.
 * - The same predecessor → successor pair is stored once.
 * - Dependencies may not form a loop.
 */
import type { UUID, WBSDependency } from "@planning/shared";

/** An element as placed in one WBS: enough for the rules. */
export interface TreeNode {
  id: UUID;
  parentId: UUID | null;
  title: string;
}
import { ValidationError } from "./errors.js";

type Pair = Pick<WBSDependency, "fromElementId" | "toElementId">;

/** Throws a ValidationError if `from → to` may not be added to `dependencies`. */
export function assertWBSDependency(
  elements: TreeNode[],
  dependencies: Pair[],
  fromId: UUID,
  toId: UUID,
): void {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const from = byId.get(fromId);
  const to = byId.get(toId);
  if (!from || !to) throw new ValidationError("Both elements must be in this WBS");
  if (fromId === toId) throw new ValidationError("An element cannot depend on itself");
  if (isAncestor(byId, fromId, toId) || isAncestor(byId, toId, fromId))
    throw new ValidationError(
      `'${to.title}' and '${from.title}' are in the same branch: an element cannot depend on its own summary or sub-elements`,
    );
  if (dependencies.some((d) => d.fromElementId === fromId && d.toElementId === toId))
    throw new ValidationError(`'${to.title}' already depends on '${from.title}'`);
  if (reaches(dependencies, toId, fromId))
    throw new ValidationError(
      `'${from.title}' already follows '${to.title}': this dependency would make a loop`,
    );
}

/**
 * Throws if, after a move, a dependency links an element to its own summary or
 * sub-elements. `elements` is the tree as it would be after the move.
 */
export function assertMoveKeepsDependencies(elements: TreeNode[], dependencies: Pair[]): void {
  const byId = new Map(elements.map((e) => [e.id, e]));
  for (const d of dependencies) {
    if (
      isAncestor(byId, d.fromElementId, d.toElementId) ||
      isAncestor(byId, d.toElementId, d.fromElementId)
    ) {
      const from = byId.get(d.fromElementId)?.title ?? "?";
      const to = byId.get(d.toElementId)?.title ?? "?";
      throw new ValidationError(
        `'${to}' depends on '${from}': an element cannot be placed in the same branch as an element it is linked to. Remove the dependency first.`,
      );
    }
  }
}

/** Whether `ancestorId` is above `id` in the tree. */
function isAncestor(byId: Map<UUID, TreeNode>, ancestorId: UUID, id: UUID): boolean {
  const seen = new Set<UUID>();
  for (let p = byId.get(id)?.parentId; p && !seen.has(p); p = byId.get(p)?.parentId) {
    if (p === ancestorId) return true;
    seen.add(p);
  }
  return false;
}

/** Whether following dependencies from `start` reaches `target`. */
function reaches(dependencies: Pair[], start: UUID, target: UUID): boolean {
  const next = new Map<UUID, UUID[]>();
  for (const d of dependencies)
    next.set(d.fromElementId, [...(next.get(d.fromElementId) ?? []), d.toElementId]);
  const seen = new Set<UUID>();
  const stack = [start];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(next.get(id) ?? []));
  }
  return false;
}
