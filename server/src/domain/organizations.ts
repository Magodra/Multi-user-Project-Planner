/**
 * Rules of project organizations (pure logic, no I/O): the reporting
 * hierarchy, assistants, 2nd and 3rd reporting lines and the order of
 * positions among their siblings.
 */
import { type OrgPosition, type ReportingLine, reportingLevelText } from "@planning/shared";
import { RuleViolationError, ValidationError } from "./errors.js";

/** Most levels of primary reporting below the top. */
export const MAX_ORG_DEPTH = 30;

const byId = (positions: OrgPosition[]) => new Map(positions.map((p) => [p.id, p]));

/** The positions below `id` in the primary hierarchy (not including it). */
export function subordinatesOf(positions: OrgPosition[], id: string): Set<string> {
  const below = new Set<string>();
  const visit = (parentId: string) => {
    for (const p of positions)
      if (p.parentId === parentId && !below.has(p.id)) {
        below.add(p.id);
        visit(p.id);
      }
  };
  visit(id);
  return below;
}

/** Levels above a position: 0 at the top. */
function depthOf(map: Map<string, OrgPosition>, id: string | null): number {
  let depth = 0;
  for (let p = id ? map.get(id) : undefined; p?.parentId; p = map.get(p.parentId)) depth++;
  return depth;
}

/**
 * Check a position's place and kind in its organization (`positions`: the
 * organization's positions; `position`: with its new values):
 * - its parent is another position of the same organization, not below it,
 *   and not an assistant (assistants have no subordinates);
 * - an assistant has a parent and no subordinates itself;
 * - the hierarchy is at most `MAX_ORG_DEPTH` levels deep.
 */
export function assertPosition(positions: OrgPosition[], position: OrgPosition): void {
  const map = byId(positions);
  const below = subordinatesOf(positions, position.id);
  if (position.parentId !== null) {
    const parent = map.get(position.parentId);
    if (!parent || parent.organizationId !== position.organizationId)
      throw new ValidationError("The position reports to a position of another organization");
    if (parent.id === position.id || below.has(parent.id))
      throw new RuleViolationError("A position cannot report to itself or to its subordinates");
    if (parent.assistant)
      throw new RuleViolationError(`'${parent.title}' is an assistant and has no subordinates`);
    if (depthOf(map, parent.id) + 1 + depthBelow(positions, position.id) > MAX_ORG_DEPTH)
      throw new RuleViolationError(`An organization has at most ${MAX_ORG_DEPTH} levels`);
  }
  if (position.assistant) {
    if (position.parentId === null)
      throw new RuleViolationError("An assistant assists a position: choose whom it reports to");
    if (below.size > 0)
      throw new RuleViolationError(
        `'${position.title}' has subordinates, so it cannot be an assistant`,
      );
  }
}

/** Levels below a position (0 without subordinates). */
function depthBelow(positions: OrgPosition[], id: string): number {
  const children = positions.filter((p) => p.parentId === id);
  return children.length === 0
    ? 0
    : 1 + Math.max(...children.map((c) => depthBelow(positions, c.id)));
}

/**
 * Check 2nd and 3rd reporting lines: each to another position of the same
 * organization, not to the position's primary manager, not to one of its
 * subordinates, and each manager once.
 */
export function assertReportingLines(
  positions: OrgPosition[],
  position: Pick<OrgPosition, "id" | "parentId" | "organizationId" | "title">,
  lines: ReportingLine[],
): void {
  const map = byId(positions);
  const below = subordinatesOf(positions, position.id);
  const seen = new Set<string>();
  for (const line of lines) {
    const manager = map.get(line.managerId);
    if (!manager || manager.organizationId !== position.organizationId)
      throw new ValidationError(
        `The ${reportingLevelText(line.level)} line goes to a position of another organization`,
      );
    if (manager.id === position.id)
      throw new RuleViolationError("A position cannot report to itself");
    if (manager.id === position.parentId)
      throw new RuleViolationError(
        `'${position.title}' already reports to '${manager.title}' as its primary line`,
      );
    if (below.has(manager.id))
      throw new RuleViolationError(
        `'${position.title}' cannot report to '${manager.title}', which reports to it`,
      );
    if (seen.has(manager.id))
      throw new RuleViolationError(`'${position.title}' reports to '${manager.title}' once`);
    seen.add(manager.id);
  }
}

/**
 * The ids of `parentId`'s children in their new order, with `movingId` placed
 * at `place` (1 = first; undefined = last) or, when it is not moving there,
 * kept where it is.
 */
export function siblingOrder(
  positions: OrgPosition[],
  parentId: string | null,
  movingId: string | null,
  place?: number,
): string[] {
  const siblings = positions
    .filter((p) => p.parentId === parentId && p.id !== movingId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
    .map((p) => p.id);
  if (movingId === null) return siblings;
  const at = place === undefined ? siblings.length : Math.min(place - 1, siblings.length);
  siblings.splice(at, 0, movingId);
  return siblings;
}

/**
 * What deleting a position changes in the others: its subordinates take its
 * place under its parent (in its place among the siblings), and reporting
 * lines to it are removed. Returns the changed positions (new values).
 */
export function afterRemoval(positions: OrgPosition[], removed: OrgPosition): OrgPosition[] {
  const changed = new Map<string, OrgPosition>();
  const rest = positions.filter((p) => p.id !== removed.id);
  // The removed position's place, then its subordinates in their order, then the siblings after it.
  const before = siblingOrder(positions, removed.parentId, null);
  const children = siblingOrder(positions, removed.id, null);
  const order = before.flatMap((id) => (id === removed.id ? children : [id]));
  const parent = removed.parentId ? rest.find((p) => p.id === removed.parentId) : null;
  for (const p of rest) {
    let next = p;
    const i = order.indexOf(p.id);
    if (i >= 0 && (p.parentId !== removed.parentId || p.sortOrder !== i + 1))
      next = { ...next, parentId: removed.parentId, sortOrder: i + 1 };
    // An assistant under the removed position, now under its parent or at the top.
    if (next.assistant && next.parentId !== p.parentId && (!parent || parent.assistant))
      next = { ...next, assistant: false };
    // Its former 2nd/3rd manager may now be its primary one.
    const lines = next.reportsTo.filter(
      (l) => l.managerId !== removed.id && l.managerId !== next.parentId,
    );
    if (lines.length !== next.reportsTo.length) next = { ...next, reportsTo: lines };
    if (next !== p) changed.set(p.id, next);
  }
  return [...changed.values()];
}
