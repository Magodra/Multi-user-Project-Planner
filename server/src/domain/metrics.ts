/**
 * Numbers over time, from what exists now and the AuditLog: an item counts from
 * its creation until its deletion.
 */
import {
  type AuditLogEntry,
  type MetricPoint,
  type OrgPosition,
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
  return [...taskLifetimeMap(tasks, log).values()];
}

/** Each task's lifetime by id, the existing tasks first. */
export function taskLifetimeMap(tasks: Task[], log: AuditLogEntry[]): Map<string, Lifetime> {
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

  const result = new Map<string, Lifetime>(
    tasks.map((t) => [t.id, { from: t.createdAt, to: null }]),
  );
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
    if (to) result.set(id, { from, to });
  }
  return result;
}

/** Products have been logged from the start, so deleted ones are always known. */
export function productLifetimes(products: Product[], log: AuditLogEntry[]): Lifetime[] {
  return [...productLifetimeMap(products, log).values()];
}

export function productLifetimeMap(
  products: Product[],
  log: AuditLogEntry[],
): Map<string, Lifetime> {
  const result = new Map<string, Lifetime>(
    products.map((p) => [p.id, { from: p.createdAt, to: null }]),
  );
  const created = new Map<string, string>();
  for (const e of log) {
    if (e.entityType !== "product") continue;
    if (e.action === "create") created.set(e.entityId, e.createdAt);
    const from = created.get(e.entityId);
    if (e.action === "delete" && from) result.set(e.entityId, { from, to: e.createdAt });
  }
  return result;
}

/** Work packages deleted before deletions were logged are unknown, and not counted. */
export function workPackageLifetimes(packages: WBSElement[], log: AuditLogEntry[]): Lifetime[] {
  return [...workPackageLifetimeMap(packages, log).values()];
}

export function workPackageLifetimeMap(
  packages: WBSElement[],
  log: AuditLogEntry[],
): Map<string, Lifetime> {
  const result = new Map<string, Lifetime>(
    packages.map((e) => [e.id, { from: e.createdAt, to: null }]),
  );
  for (const e of log)
    if (
      e.entityType === "wbsElement" &&
      e.action === "delete_wbs_element" &&
      e.details.isWorkPackage === true &&
      typeof e.details.createdAt === "string"
    )
      result.set(e.entityId, { from: e.details.createdAt, to: e.createdAt });
  return result;
}

/**
 * Positions of all the project's organizations by id: deleted ones from their
 * delete entries, and those deleted with their organization from its entry.
 */
export function positionLifetimeMap(
  positions: OrgPosition[],
  log: AuditLogEntry[],
): Map<string, Lifetime> {
  const result = new Map<string, Lifetime>(
    positions.map((p) => [p.id, { from: p.createdAt, to: null }]),
  );
  for (const e of log) {
    if (
      e.entityType === "orgPosition" &&
      e.action === "delete" &&
      typeof e.details.createdAt === "string"
    )
      result.set(e.entityId, { from: e.details.createdAt, to: e.createdAt });
    if (e.entityType === "organization" && e.action === "delete")
      for (const p of (e.details.positionList ?? []) as { id: string; createdAt: string }[])
        result.set(p.id, { from: p.createdAt, to: e.createdAt });
  }
  return result;
}

/** A state logged over time: from `at` on, it is `on`. */
export type StateChange = [at: string, on: boolean];

/**
 * When a state (complete, held) was on during a lifetime, from its logged
 * changes in time order. It is off at the start. `now`: the state today, for
 * an item that still exists; a state the log does not explain (changed before
 * it was logged) is taken to have changed at `changedAt`, its last change.
 */
export function stateIntervals(
  life: Lifetime,
  changes: StateChange[],
  now?: { on: boolean; changedAt: string },
): Lifetime[] {
  const result: Lifetime[] = [];
  let since: string | null = null;
  for (const [at, on] of changes) {
    if (at < life.from || (life.to !== null && at >= life.to)) continue;
    if (on && since === null) since = at;
    if (!on && since !== null) {
      result.push({ from: since, to: at });
      since = null;
    }
  }
  if (now?.on && since === null) {
    const from = now.changedAt > life.from ? now.changedAt : life.from;
    result.push({ from, to: life.to });
  } else if (now && !now.on && since !== null) {
    result.push({ from: since, to: now.changedAt > since ? now.changedAt : since });
  } else if (since !== null) result.push({ from: since, to: life.to });
  return result.filter((i) => i.to === null || i.from < i.to);
}

/** The times in both lists of intervals. */
export function intersectIntervals(a: Lifetime[], b: Lifetime[]): Lifetime[] {
  const result: Lifetime[] = [];
  for (const x of a)
    for (const y of b) {
      const from = x.from > y.from ? x.from : y.from;
      const to = x.to === null ? y.to : y.to === null ? x.to : x.to < y.to ? x.to : y.to;
      if (to === null || from < to) result.push({ from, to });
    }
  return result;
}

/** Logged changes per entity, read from the entries `read` understands. */
function changesOf(
  log: AuditLogEntry[],
  read: (e: AuditLogEntry) => boolean | undefined,
): Map<string, StateChange[]> {
  const result = new Map<string, StateChange[]>();
  for (const e of log) {
    const on = read(e);
    if (on === undefined) continue;
    const list = result.get(e.entityId) ?? [];
    list.push([e.createdAt, on]);
    result.set(e.entityId, list);
  }
  return result;
}

const isComplete = (progress: unknown): boolean | undefined =>
  typeof progress === "number" ? progress >= 100 : undefined;

/**
 * When tasks were complete (100%): tasks and milestones from their logged
 * progress; an activity while all its subtasks are (its subtasks of today).
 */
export function completedTaskIntervals(
  tasks: Task[],
  lifetimes: Map<string, Lifetime>,
  log: AuditLogEntry[],
): Lifetime[] {
  const changes = changesOf(log, (e) =>
    e.entityType === "task" && (e.action === "create" || e.action === "update")
      ? isComplete(e.details.progress)
      : undefined,
  );
  const children = new Map<string, Task[]>();
  for (const t of tasks)
    if (t.parentId) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t]);
  const done = new Map<string, Lifetime[]>();
  const of = (t: Task): Lifetime[] => {
    const known = done.get(t.id);
    if (known) return known;
    const subtasks = children.get(t.id) ?? [];
    const life = lifetimes.get(t.id) ?? { from: t.createdAt, to: null };
    const result =
      subtasks.length > 0
        ? subtasks.reduce((all, s) => intersectIntervals(all, of(s)), [life])
        : stateIntervals(life, changes.get(t.id) ?? [], {
            on: (t.progress ?? 0) >= 100,
            changedAt: t.updatedAt,
          });
    done.set(t.id, result);
    return result;
  };
  const existing = new Set(tasks.map((t) => t.id));
  return [
    ...tasks.flatMap(of),
    // Deleted tasks: as far as the log tells.
    ...[...lifetimes]
      .filter(([id]) => !existing.has(id))
      .flatMap(([id, life]) => stateIntervals(life, changes.get(id) ?? [])),
  ];
}

/** When work packages were complete (100%), from their logged progress. */
export function completedWorkPackageIntervals(
  packages: WBSElement[],
  lifetimes: Map<string, Lifetime>,
  log: AuditLogEntry[],
): Lifetime[] {
  const changes = changesOf(log, (e) =>
    e.entityType === "wbsElement" && e.action === "update_wbs_element"
      ? isComplete((e.details.changes as { progress?: unknown } | undefined)?.progress)
      : undefined,
  );
  const now = new Map(packages.map((p) => [p.id, p]));
  return [...lifetimes].flatMap(([id, life]) => {
    const p = now.get(id);
    return stateIntervals(
      life,
      changes.get(id) ?? [],
      p && { on: (p.progress ?? 0) >= 100, changedAt: p.updatedAt },
    );
  });
}

/** When products were complete (100%), from the progress logged on create and update. */
export function completedProductIntervals(
  products: Product[],
  lifetimes: Map<string, Lifetime>,
  log: AuditLogEntry[],
): Lifetime[] {
  const changes = changesOf(log, (e) =>
    e.entityType === "product" && (e.action === "create" || e.action === "update")
      ? isComplete(e.details.progress)
      : undefined,
  );
  const now = new Map(products.map((p) => [p.id, p]));
  return [...lifetimes].flatMap(([id, life]) => {
    const p = now.get(id);
    return stateIntervals(
      life,
      changes.get(id) ?? [],
      p && { on: (p.progress ?? 0) >= 100, changedAt: p.updatedAt },
    );
  });
}

/** When positions were held by someone, from the holders logged on create and update. */
export function heldPositionIntervals(
  positions: OrgPosition[],
  lifetimes: Map<string, Lifetime>,
  log: AuditLogEntry[],
): Lifetime[] {
  const changes = changesOf(log, (e) =>
    e.entityType === "orgPosition" &&
    (e.action === "create" || e.action === "update") &&
    "userId" in e.details
      ? e.details.userId !== null
      : undefined,
  );
  const now = new Map(positions.map((p) => [p.id, p]));
  return [...lifetimes].flatMap(([id, life]) => {
    const p = now.get(id);
    return stateIntervals(
      life,
      changes.get(id) ?? [],
      p && { on: p.userId !== null, changedAt: p.updatedAt },
    );
  });
}
