/** Report rules: stored definitions from before elements existed, and removing deleted content. */
import type {
  IsoDateTime,
  ItemKind,
  PlanElement,
  ReportDefinition,
  ReportElement,
  TaskListElement,
} from "@planning/shared";

/** How reports were stored before they were built from elements. */
interface LegacyReport {
  planIds?: string[];
  timelineIds?: string[];
  baselineIds?: string[];
  rangeStart?: IsoDateTime | null;
  rangeEnd?: IsoDateTime | null;
  filter?: { nameContains?: string; kinds?: ItemKind[] };
}

/**
 * A definition with elements only. Old ones had plans, shown as tables of
 * tasks compared with baselines, and timelines: they become a task list per
 * plan and a timeline element each.
 */
export function normalizeReport(stored: ReportDefinition): ReportDefinition {
  const { id, version, createdAt, createdBy, updatedAt, updatedBy, projectId, name } = stored;
  const meta = { id, version, createdAt, createdBy, updatedAt, updatedBy, projectId, name };
  // Missing on definitions stored before elements existed.
  if ((stored.elements as ReportElement[] | undefined) !== undefined)
    return {
      ...meta,
      // Settings added after elements were first stored.
      elements: stored.elements.map((e) =>
        (e.kind as string) === "wbs"
          ? // Its name before there was also a WBS graph.
            ({ ...e, kind: "wbsList" } as ReportElement)
          : e.kind === "headerFooter"
            ? { ...e, size: e.size ?? null, orientation: e.orientation ?? null }
            : e.kind === "picture"
              ? { ...e, caption: e.caption ?? "" }
              : e,
      ),
    };
  const old = stored as unknown as LegacyReport;
  const lists = (old.planIds ?? []).map((planId): TaskListElement => ({
    id: `plan-${planId}`,
    kind: "taskList",
    title: "",
    planId,
    baselineIds: old.baselineIds ?? [],
    rangeStart: old.rangeStart ?? null,
    rangeEnd: old.rangeEnd ?? null,
    kinds: old.filter?.kinds ?? [],
    nameContains: old.filter?.nameContains ?? "",
  }));
  const timelines = (old.timelineIds ?? []).map((timelineId): ReportElement => ({
    id: `timeline-${timelineId}`,
    kind: "timeline",
    title: "",
    timelineId,
  }));
  return { ...meta, elements: [...lists, ...timelines] };
}

/** Something a report can show that can be deleted. */
export type ReportSource =
  | { planId: string }
  | { wbsProjectId: string }
  | { timelineId: string }
  | { activityNetworkId: string }
  | { viewId: string }
  | { organizationId: string };

/** Does the element show this plan, WBS, timeline, activity network, product view or organization? */
export function showsSource(element: ReportElement, source: ReportSource): boolean {
  return Object.entries(source).every(
    ([key, id]) => (element as unknown as Record<string, unknown>)[key] === id,
  );
}

/** May the report be run as of a baseline of this plan? Only if it shows the plan's tasks. */
export const showsTasksOf = (
  element: ReportElement,
  planId: string,
): element is PlanElement | TaskListElement =>
  (element.kind === "plan" && element.planId === planId) ||
  (element.kind === "taskList" && (element.planId === null || element.planId === planId));

/** The definition for AI clients: a picture's data would only fill their context. */
export const withoutPictures = (def: ReportDefinition): ReportDefinition => ({
  ...def,
  elements: def.elements.map((e) =>
    e.kind === "picture" && e.image ? { ...e, image: "(picture data left out)" } : e,
  ),
});
