/**
 * A new task for a work package ("+ Task" under Connected tasks): its
 * predecessors follow the work package's incoming dependencies on other work
 * packages that have tasks. No I/O.
 */
import {
  type PlanView,
  type UUID,
  type WBSDependency,
  type WorkPackageTask,
  dependencyLabel,
} from "@planning/shared";

/** The task ID a task has in a plan: its own number, or the local number of its use there. */
export function localTaskNumber(view: PlanView, taskId: UUID): number | null {
  const own = view.items.find((t) => t.id === taskId);
  if (own) return own.taskNumber;
  return view.references.find((r) => r.itemId === taskId)?.taskNumber ?? null;
}

export interface SuggestedPredecessors {
  /** In predecessor notation, e.g. "4; 7SS+2d"; empty when there are none. */
  text: string;
  /** Tasks of preceding work packages that are not shown in the plan, so cannot be predecessors there. */
  elsewhere: WorkPackageTask[];
}

/**
 * Predecessors for a new task of `workPackageId` in `view`'s plan: for each
 * dependency on it from another work package, that work package's tasks with
 * the dependency's type and lag ("FS" is left out, being the default).
 * `tasksOf` holds the tasks of the preceding work packages.
 */
export function suggestedPredecessors(
  view: PlanView,
  workPackageId: UUID,
  dependencies: WBSDependency[],
  tasksOf: ReadonlyMap<UUID, WorkPackageTask[]>,
): SuggestedPredecessors {
  const entries: string[] = [];
  const seen = new Set<string>();
  const elsewhere: WorkPackageTask[] = [];
  for (const d of dependencies) {
    if (d.toElementId !== workPackageId || d.fromElementId === workPackageId) continue;
    const label = dependencyLabel(d);
    for (const task of tasksOf.get(d.fromElementId) ?? []) {
      const n = localTaskNumber(view, task.taskId);
      if (n === null) {
        if (!elsewhere.some((t) => t.taskId === task.taskId)) elsewhere.push(task);
        continue;
      }
      const entry = `${n}${label === "FS" ? "" : label}`;
      if (!seen.has(entry)) {
        seen.add(entry);
        entries.push(entry);
      }
    }
  }
  return { text: entries.join("; "), elsewhere };
}
