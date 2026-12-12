/**
 * Numbers over time, from what exists now and the AuditLog: an item counts from
 * its creation until its deletion.
 */
import {
  type AuditLogEntry,
  type MetricPoint,
  type Product,
  type Task,
  type WBSElement,
  toDateInputValue,
} from "@planning/shared";

export interface Lifetime {
  from: string;
  /** null = still there. */
  to: string | null;
}

/** The number at the end of each day on which it changed. */
export function dailyCounts(lifetimes: Lifetime[]): MetricPoint[] {
  const changes = new Map<string, number>();
  const add = (iso: string, n: number) => {
    const day = toDateInputValue(iso);
    changes.set(day, (changes.get(day) ?? 0) + n);
  };
  for (const { from, to } of lifetimes) {
    add(from, 1);
    if (to) add(to, -1);
  }
  let count = 0;
  return [...changes]
    .filter(([, n]) => n !== 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, n]) => ({ date, count: (count += n) }));
}

/** `log`: the project's entries in time order. */
export function taskLifetimes(tasks: Task[], log: AuditLogEntry[]): Lifetime[] {
  const existing = new Set(tasks.map((t) => t.id));
  const created = new Map<string, string>();
  const deleted = new Map<string, string>();
  const lastSeen = new Map<string, string>();
  const planDeletions = log.filter((e) => e.entityType === "plan" && e.action === "delete");
  for (const e of log) {
    if (e.entityType !== "task") continue;
    lastSeen.set(e.entityId, e.createdAt);
    if (e.action === "create") created.set(e.entityId, e.createdAt);
    if (e.action === "delete") deleted.set(e.entityId, e.createdAt);
  }
  // Tasks deleted with their plan have no entry of their own.
  for (const e of planDeletions)
    if (Array.isArray(e.details.taskIds))
      for (const id of e.details.taskIds as string[]) deleted.set(id, e.createdAt);

  const result: Lifetime[] = tasks.map((t) => ({ from: t.createdAt, to: null }));
  for (const [id, from] of created) {
    if (existing.has(id)) continue;
    // Plan deletions logged before they listed their tasks: the first one after
    // the task was last heard of.
    const to =
      deleted.get(id) ??
      planDeletions.find(
        (e) =>
          !e.details.taskIds &&
          Number(e.details.tasks) > 0 &&
          e.createdAt >= (lastSeen.get(id) ?? from),
      )?.createdAt;
    if (to) result.push({ from, to });
  }
  return result;
}

/** Products have been logged from the start, so deleted ones are always known. */
export function productLifetimes(products: Product[], log: AuditLogEntry[]): Lifetime[] {
  const result: Lifetime[] = products.map((p) => ({ from: p.createdAt, to: null }));
  const created = new Map<string, string>();
  for (const e of log) {
    if (e.entityType !== "product") continue;
    if (e.action === "create") created.set(e.entityId, e.createdAt);
    const from = created.get(e.entityId);
    if (e.action === "delete" && from) result.push({ from, to: e.createdAt });
  }
  return result;
}

/** Work packages deleted before deletions were logged are unknown, and not counted. */
export function workPackageLifetimes(packages: WBSElement[], log: AuditLogEntry[]): Lifetime[] {
  const result: Lifetime[] = packages.map((e) => ({ from: e.createdAt, to: null }));
  for (const e of log)
    if (
      e.entityType === "wbsElement" &&
      e.action === "delete_wbs_element" &&
      e.details.isWorkPackage === true &&
      typeof e.details.createdAt === "string"
    )
      result.push({ from: e.details.createdAt, to: e.createdAt });
  return result;
}
