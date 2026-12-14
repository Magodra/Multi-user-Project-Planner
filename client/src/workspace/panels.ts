import { createContext, useContext } from "react";
import { useDroppable } from "@dnd-kit/core";
import {
  type ActivityNetwork,
  METRIC_WIDGET_KINDS,
  type MetricWidget,
  type Organization,
  type ProductView,
  type ProductViewFilter,
  type WBSProject,
} from "@planning/shared";

/** Panel kinds of the Dockview workspace and their parameters. */
export interface PanelParams {
  gantt: { planId: string };
  planItems: { planId: string };
  timeline: { timelineId: string };
  calendar: { planIds: string[] };
  approvals: Record<string, never>;
  baselines: { planId: string };
  reports: Record<string, never>;
  project: Record<string, never>;
  members: Record<string, never>;
  wbs: { wbsProjectId: string };
  activityNetwork: { networkId: string };
  /** The project's products: all (viewId null) or those of a saved product view. */
  products: { viewId: string | null };
  /** One organization's chart. */
  organization: { organizationId: string };
}

export type PanelKind = keyof PanelParams;

export interface WorkspaceActions {
  openPanel<K extends PanelKind>(kind: K, params: PanelParams[K], title: string): void;
  /** Projects expanded in the Project panel's tree (saved with the workspace). */
  expandedProjectIds: string[];
  setProjectExpanded(projectId: string, expanded: boolean): void;
  /** The Project panel's metric widgets, in order (saved with the workspace). */
  metricWidgets: MetricWidget[];
  setMetricWidgets(widgets: MetricWidget[]): void;
  /** The plan last chosen for a work package's new task (saved with the workspace). */
  taskPlanId: string | null;
  setTaskPlanId(planId: string): void;
  /** A plan was renamed (`newName`) or deleted (null): retitle or close its panels. */
  planChanged(planId: string, oldName: string, newName: string | null): void;
  /** WBS projects of the workspace's project (shared by the top bar, tree and WBS panels). */
  wbsProjects: WBSProject[];
  reloadWBSProjects(): Promise<void>;
  /** Open the WBS dialog: edit `wbs`, or create a new WBS project (null). */
  editWBS(wbs: WBSProject | null): void;
  /** A WBS project was saved or deleted (`saved` null) outside the dialog: refresh the list, retitle or close its panel. */
  wbsChanged(before: WBSProject | null, saved: WBSProject | null): void;
  /** Activity networks of the workspace's project (shared by the top bar and the tree). */
  activityNetworks: ActivityNetwork[];
  /** Open the activity network dialog to edit or delete `network`. */
  editActivityNetwork(network: ActivityNetwork): void;
  /** An activity network was renamed (`name`) or deleted (null): reload the list, retitle or close its panel. */
  activityNetworkChanged(networkId: string, name: string | null): void;
  /** Saved product views of the workspace's project (top bar, tree, product panels). */
  productViews: ProductView[];
  /**
   * Open the product view dialog: edit `view`, or create one (null), starting
   * from `filter` (e.g. the filter set in a Products panel).
   */
  editProductView(view: ProductView | null, filter?: ProductViewFilter): void;
  /** Organizations of the workspace's project (top bar, tree, report editor, their panels). */
  organizations: Organization[];
  /** Open the organization dialog: edit or delete `organization`, or create one (null). */
  editOrganization(organization: Organization | null): void;
}

/** Shown until the user changes the widgets. */
export const DEFAULT_METRIC_WIDGETS: MetricWidget[] = METRIC_WIDGET_KINDS.map((kind) => ({
  kind,
  wide: false,
  range: "all",
}));

export const WorkspaceActionsContext = createContext<WorkspaceActions>({
  openPanel: () => undefined,
  expandedProjectIds: [],
  setProjectExpanded: () => undefined,
  metricWidgets: DEFAULT_METRIC_WIDGETS,
  setMetricWidgets: () => undefined,
  taskPlanId: null,
  setTaskPlanId: () => undefined,
  planChanged: () => undefined,
  wbsProjects: [],
  reloadWBSProjects: () => Promise.resolve(),
  editWBS: () => undefined,
  wbsChanged: () => undefined,
  activityNetworks: [],
  editActivityNetwork: () => undefined,
  activityNetworkChanged: () => undefined,
  productViews: [],
  editProductView: () => undefined,
  organizations: [],
  editOrganization: () => undefined,
});

export function useWorkspaceActions(): WorkspaceActions {
  return useContext(WorkspaceActionsContext);
}

/** Drag payloads shared by dnd-kit sources and drop targets across panels. */
export interface PlanItemDragData {
  type: "plan-item";
  itemId: string;
  /** Plan the task belongs to (its owner plan). */
  planId: string;
  name: string;
  external: boolean;
}

/** A plan panel (Gantt or task list) that accepts tasks from other plans for monitoring. */
export interface PlanDropData {
  type: "plan";
  planId: string;
}

/** Make a panel a drop target for tasks of other plans; `isOver` only for such tasks. */
export function usePlanDropTarget(panel: string, planId: string) {
  const data: PlanDropData = { type: "plan", planId };
  const { setNodeRef, isOver, active } = useDroppable({ id: `plan:${panel}:${planId}`, data });
  const dragged = active?.data.current as PlanItemDragData | undefined;
  return {
    setNodeRef,
    isOver: isOver && dragged?.type === "plan-item" && dragged.planId !== planId,
  };
}

/** An open timeline panel; the view finds the exact spot from the pointer position. */
export interface TimelineDropData {
  type: "timeline";
  timelineId: string;
}

/** An open WBS panel; the view finds the work package under the pointer. */
export interface WBSDropData {
  type: "wbs";
  wbsProjectId: string;
}
