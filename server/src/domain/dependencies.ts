/** Rules for task order, task numbers and dependencies (CLAUDE.md §4). Pure logic, no I/O. */
import {
  type Dependency,
  type Granularity,
  type Schedule,
  type WorkingCalendar,
  addCalendarUnits,
  addWorkingLag,
  compareIso,
  makeSchedule,
  startOfUnit,
} from "@planning/shared";
import { RuleViolationError } from "./errors.js";

/** Anything placed among siblings in a plan: tasks and references share one order. */
export interface Orderable {
  id: string;
  sortOrder: number;
  name: string;
}

/** Order of tasks (and references) among their siblings, as shown in the plan. */
export function compareTaskOrder(a: Orderable, b: Orderable): number {
  return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/**
 * New sortOrder values after moving one task up or down among its siblings.
 * Siblings are renumbered 0..n-1; only tasks whose value changes are returned.
 * Empty when the task is already first (up) or last (down).
 */
export function reorderSiblings(
  siblings: Orderable[],
  taskId: string,
  direction: "up" | "down",
): Map<string, number> {
  const ordered = [...siblings].sort(compareTaskOrder);
  const index = ordered.findIndex((t) => t.id === taskId);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= ordered.length) return new Map();
  [ordered[index], ordered[target]] = [ordered[target]!, ordered[index]!];
  const changes = new Map<string, number>();
  ordered.forEach((t, i) => {
    if (t.sortOrder !== i) changes.set(t.id, i);
  });
  return changes;
}

/**
 * Task numbers for tasks stored before numbers existed, continuing after the
 * highest existing number in creation order. Deterministic, so a view and a
 * later write that persists them agree.
 */
export function missingTaskNumbers(
  planTasks: { id: string; taskNumber?: number; createdAt: string }[],
): Map<string, number> {
  let next = planTasks.reduce((max, t) => Math.max(max, t.taskNumber ?? 0), 0);
  const result = new Map<string, number>();
  const unnumbered = planTasks
    .filter((t) => t.taskNumber === undefined)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const t of unnumbered) result.set(t.id, ++next);
  return result;
}

/**
 * Dependencies stored before lag units (or plans) existed: the lag is in the
 * successor's granularity and the dependency belongs to the successor's plan.
 */
export function normalizeDependency(
  dep: Dependency,
  successor: { granularity: Granularity; planId: string },
): Dependency {
  return {
    ...dep,
    lagUnit: dep.lagUnit ?? successor.granularity,
    planId: dep.planId ?? successor.planId,
  };
}

/** A task or external task as placed in one plan's hierarchy. */
export interface PlacedNode {
  id: string;
  parentId: string | null;
  name: string;
}

/** A task cannot be linked to its own activity (or the activity to one of its subtasks). */
export function assertNotOwnActivity(
  from: PlacedNode,
  to: PlacedNode,
  byId: Map<string, PlacedNode>,
): void {
  const isAncestor = (ancestor: PlacedNode, of: PlacedNode) => {
    let cursor = of.parentId;
    while (cursor !== null) {
      if (cursor === ancestor.id) return true;
      cursor = byId.get(cursor)?.parentId ?? null;
    }
    return false;
  };
  if (isAncestor(from, to) || isAncestor(to, from))
    throw new RuleViolationError(
      `'${from.name}' and '${to.name}' are an activity and its subtask and cannot be linked`,
    );
}

/** Adding from → to must not close a loop through the existing dependencies. */
export function assertNoDependencyCycle(
  fromItemId: string,
  toItemId: string,
  existing: Pick<Dependency, "fromItemId" | "toItemId">[],
): void {
  const successors = new Map<string, string[]>();
  for (const d of existing)
    successors.set(d.fromItemId, [...(successors.get(d.fromItemId) ?? []), d.toItemId]);
  // A loop exists if `from` can already be reached from `to`.
  const seen = new Set<string>();
  const stack = [toItemId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (id === fromItemId) throw new RuleViolationError("This dependency would create a loop");
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(successors.get(id) ?? []));
  }
}

export interface DependencyCheck {
  /** Earliest allowed start (FS, SS) or finish (FF, SF) of the successor. */
  required: string;
  /** The successor's actual start or finish. */
  actual: string;
  /** True when the successor starts or finishes too early; later (slack) is fine. */
  violated: boolean;
}

/**
 * Whether a successor respects a dependency. FS: start ≥ predecessor's end +
 * lag; SS: start ≥ predecessor's start + lag; FF: end ≥ predecessor's end +
 * lag; SF: end ≥ predecessor's start + lag. Lag is working time on the
 * plan's calendar (`addWorkingLag`; negative = lead). Slack is allowed.
 */
export function checkDependency(
  dep: Pick<Dependency, "type" | "lag" | "lagUnit">,
  predecessor: Schedule,
  successor: Schedule,
  calendar: WorkingCalendar,
): DependencyCheck {
  const fromEnd = dep.type === "FS" || dep.type === "FF";
  const toStart = dep.type === "FS" || dep.type === "SS";
  const anchor = fromEnd ? predecessor.end : predecessor.start;
  const required = addWorkingLag(anchor, dep.lag, dep.lagUnit, calendar);
  const actual = toStart ? successor.start : successor.end;
  return { required, actual, violated: compareIso(actual, required) < 0 };
}

/** A predecessor of a task that is still to be scheduled. */
export interface PredecessorConstraint {
  dep: Pick<Dependency, "type" | "lag" | "lagUnit">;
  predecessor: Schedule;
}

/** Hard stop for stepping a start forward; far beyond any real lag. */
const MAX_STEPS = 10_000;

/**
 * The schedule of a new task: at `from` or later, as early as every
 * predecessor's dependency allows (see `checkDependency`). Hour and day tasks
 * start at a working moment. Nothing else is moved.
 */
export function earliestSchedule(
  from: string,
  duration: number,
  granularity: Granularity,
  constraints: PredecessorConstraint[],
  calendar: WorkingCalendar,
): Schedule {
  let start = startOfUnit(from, granularity);
  for (const { dep, predecessor } of constraints) {
    const anchor = dep.type === "FS" || dep.type === "FF" ? predecessor.end : predecessor.start;
    const required = addWorkingLag(anchor, dep.lag, dep.lagUnit, calendar);
    // A finish constraint: start the task's duration before the required finish.
    const candidate =
      dep.type === "FS" || dep.type === "SS" || duration === 0
        ? required
        : granularity === "hours" || granularity === "days"
          ? addWorkingLag(required, -duration, granularity, calendar)
          : addCalendarUnits(required, -duration, granularity);
    if (compareIso(candidate, start) > 0) start = candidate;
  }
  const working = (at: string) =>
    granularity === "hours" || granularity === "days"
      ? addWorkingLag(addWorkingLag(at, 1, granularity, calendar), -1, granularity, calendar)
      : at;
  let schedule = makeSchedule(
    working(startOfUnit(start, granularity)),
    duration,
    granularity,
    calendar,
  );
  // Snapping to the unit may start it too early: step forward until every dependency holds.
  for (
    let i = 0;
    i < MAX_STEPS &&
    constraints.some((c) => checkDependency(c.dep, c.predecessor, schedule, calendar).violated);
    i++
  )
    schedule = makeSchedule(
      working(addCalendarUnits(schedule.start, 1, granularity)),
      duration,
      granularity,
      calendar,
    );
  return schedule;
}

/**
 * Ids in an order where each comes after those it depends on (`deps`: from →
 * to, both among `ids`), otherwise in the given order. Loops are not expected
 * (WBS dependencies have none); any left over keep the given order at the end.
 */
export function dependencyOrder(
  ids: string[],
  deps: { fromElementId: string; toElementId: string }[],
): string[] {
  const waiting = new Map(ids.map((id) => [id, 0]));
  for (const d of deps) waiting.set(d.toElementId, (waiting.get(d.toElementId) ?? 0) + 1);
  const out: string[] = [];
  const done = new Set<string>();
  for (let progress = true; progress && out.length < ids.length;) {
    progress = false;
    for (const id of ids) {
      if (done.has(id) || (waiting.get(id) ?? 0) > 0) continue;
      done.add(id);
      out.push(id);
      progress = true;
      for (const d of deps)
        if (d.fromElementId === id) waiting.set(d.toElementId, waiting.get(d.toElementId)! - 1);
      break;
    }
  }
  return [...out, ...ids.filter((id) => !done.has(id))];
}
