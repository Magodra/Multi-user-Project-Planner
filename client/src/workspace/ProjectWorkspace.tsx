/**
 * Multi-panel workspace (Dockview). The layout is serialised and saved as the
 * user's Workspace. One dnd-kit DndContext spans all panels, so items can be
 * dragged from a plan panel into a timeline panel.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FunctionComponent } from "react";
import {
  DockviewReact,
  themeLight,
  type BuiltInContextMenuItem,
  type DockviewApi,
  type DockviewReadyEvent,
  type GetTabContextMenuItemsParams,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import {
  type CollisionDetection,
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  type ActivityNetwork,
  type MetricWidget,
  type Organization,
  type ProductView,
  type ProductViewFilter,
  type WBSProject,
  type WorkspaceViewState,
  addCalendarUnits,
  nowIso,
  startOfUnit,
} from "@planning/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { PageHeader } from "../components/PageHeader";
import { type ContentKind, ContentIcon } from "../components/icons";
import { ErrorText } from "../components/ui";
import { ApprovalInbox } from "../views/approvals/ApprovalInbox";
import { BaselinesView } from "../views/approvals/BaselinesView";
import { CalendarView } from "../views/calendar/CalendarView";
import { GanttView } from "../views/gantt/GanttView";
import { PlanItemsView } from "../views/gantt/PlanItemsView";
import { MembersView } from "../views/project/MembersView";
import { NewPlanDialog } from "../views/project/NewPlanDialog";
import { OrgChartView } from "../views/organization/OrgChartView";
import { OrganizationDialog } from "../views/organization/OrganizationDialog";
import { ProjectView } from "../views/project/ProjectView";
import { ReportsView } from "../views/reports/ReportsView";
import { ProductViewDialog } from "../views/products/ProductViewDialog";
import { ProductsView } from "../views/products/ProductsView";
import { ActivityNetworkDialog } from "../views/wbs/ActivityNetworkDialog";
import { ActivityNetworkPanel } from "../views/wbs/ActivityNetworkPanel";
import { WBSProjectDialog } from "../views/wbs/WBSProjectDialog";
import { WBSView, dropOnWBS, highlightWBSDrop } from "../views/wbs/WBSView";
import {
  TimelineView,
  dropOnTimeline,
  highlightTimelineDrop,
} from "../views/timeline/TimelineView";
import { useLive, useProject } from "./ProjectContext";
import { TopButton, TopMenu } from "./TopMenu";
import {
  DEFAULT_METRIC_WIDGETS,
  type PanelKind,
  type PanelParams,
  type PlanDropData,
  type PlanItemDragData,
  type TimelineDropData,
  type WorkspaceActions,
  type WBSDropData,
  WorkspaceActionsContext,
} from "./panels";

type Props<K extends PanelKind> = IDockviewPanelProps<PanelParams[K]>;

const components: Record<PanelKind, FunctionComponent<IDockviewPanelProps>> = {
  gantt: (p: Props<"gantt">) => <GanttView planId={p.params.planId} />,
  planItems: (p: Props<"planItems">) => <PlanItemsView planId={p.params.planId} />,
  timeline: (p: Props<"timeline">) => <TimelineView timelineId={p.params.timelineId} />,
  calendar: (p: Props<"calendar">) => <CalendarView planIds={p.params.planIds ?? []} />,
  approvals: () => <ApprovalInbox />,
  baselines: (p: Props<"baselines">) => <BaselinesView planId={p.params.planId} />,
  reports: () => <ReportsView />,
  project: () => <ProjectView />,
  members: () => <MembersView />,
  wbs: (p: Props<"wbs">) => <WBSView wbsProjectId={p.params.wbsProjectId} />,
  activityNetwork: (p: Props<"activityNetwork">) => (
    <ActivityNetworkPanel networkId={p.params.networkId} />
  ),
  products: (p: Props<"products">) => <ProductsView viewId={p.params.viewId ?? null} />,
  organization: (p: Props<"organization">) => (
    <OrgChartView organizationId={p.params.organizationId} />
  ),
};

/** The icon shown on each panel kind's tab (none for baselines). */
const TAB_ICONS: Partial<Record<PanelKind, ContentKind>> = {
  gantt: "plan",
  planItems: "plan",
  timeline: "timeline",
  calendar: "calendar",
  reports: "report",
  project: "project",
  members: "members",
  approvals: "approvals",
  wbs: "wbs",
  activityNetwork: "activityNetwork",
  organization: "organization",
};

/** A Products panel's tab icon: the product view icon for a saved view. */
const tabIconOf = (component: PanelKind, params: unknown): ContentKind | undefined =>
  component === "products"
    ? (params as PanelParams["products"] | undefined)?.viewId
      ? "productView"
      : "products"
    : TAB_ICONS[component];

/**
 * A tab like Dockview's default one (title, close button, middle-click closes)
 * with the content's icon in front. Written out rather than wrapping
 * DockviewDefaultTab, whose close buttons are all named "Close tab": here each
 * is named after its panel, as in Dockview's plain tabs.
 */
function IconTab({ api, params }: IDockviewPanelHeaderProps) {
  const [title, setTitle] = useState(api.title ?? "");
  useEffect(() => {
    setTitle(api.title ?? "");
    const sub = api.onDidTitleChange((e) => setTitle(e.title));
    return () => sub.dispose();
  }, [api]);
  const middleDown = useRef(false);
  const kind = tabIconOf(api.component as PanelKind, params);
  return (
    <div
      className="dv-default-tab pp-tab"
      onPointerDown={(e) => (middleDown.current = e.button === 1)}
      onPointerUp={(e) => {
        if (middleDown.current && e.button === 1) api.close();
        middleDown.current = false;
      }}
      onPointerLeave={() => (middleDown.current = false)}
      onDoubleClick={(e) => {
        if ((e.target as Element).closest("button")) return;
        toggleMaximized(api.group.api);
      }}
    >
      {kind && <ContentIcon kind={kind} />}
      <span className="dv-default-tab-content">{title}</span>
      <button
        type="button"
        className="dv-default-tab-action"
        aria-label={`Close ${title}`}
        onPointerDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.preventDefault();
          api.close();
        }}
      >
        <svg
          height="11"
          width="11"
          viewBox="0 0 28 28"
          aria-hidden
          focusable="false"
          className="dv-svg"
        >
          <path d="M2.1 27.3L0 25.2L11.55 13.65L0 2.1L2.1 0L13.65 11.55L25.2 0L27.3 2.1L15.75 13.65L27.3 25.2L25.2 27.3L13.65 15.75L2.1 27.3Z" />
        </svg>
      </button>
    </div>
  );
}

type GroupApi = IDockviewHeaderActionsProps["api"];

/** Maximize a group in the grid, or restore it; floating groups stay as they are. */
function toggleMaximized(group: GroupApi) {
  if (group.location.type !== "grid") return;
  if (group.isMaximized()) group.exitMaximized();
  else group.maximize();
}

/** The tabs' right-click menu: Dockview's built-in items. */
const tabMenuItems = (_: GetTabContextMenuItemsParams): BuiltInContextMenuItem[] => [
  "maximize",
  "float",
  "separator",
  "close",
  "closeOthers",
  "closeAll",
];

/** Maximize / restore button at the right of each group's tab strip (grid groups only). */
function GroupActions({ api, containerApi }: IDockviewHeaderActionsProps) {
  const [maximized, setMaximized] = useState(() => api.isMaximized());
  const [inGrid, setInGrid] = useState(() => api.location.type === "grid");
  useEffect(() => {
    const subs = [
      containerApi.onDidMaximizedGroupChange(() => setMaximized(api.isMaximized())),
      api.onDidLocationChange((e) => setInGrid(e.location.type === "grid")),
    ];
    setMaximized(api.isMaximized());
    return () => subs.forEach((s) => s.dispose());
  }, [api, containerApi]);
  if (!inGrid) return null;
  const label = maximized ? "Restore panel" : "Maximize panel";
  return (
    <div className="pp-group-actions">
      <button
        type="button"
        className="pp-group-action"
        aria-label={label}
        aria-pressed={maximized}
        title={`${label} (or double-click its tab)`}
        onClick={() => toggleMaximized(api)}
      >
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden focusable="false">
          {maximized ? (
            <path
              d="M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            />
          ) : (
            <path
              d="M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            />
          )}
        </svg>
      </button>
    </div>
  );
}

const SAVE_DELAY_MS = 1000;

/** Drop on what is under the pointer; else on the largest overlap. */
const dropUnderPointer: CollisionDetection = (args) => {
  const underPointer = pointerWithin(args);
  return underPointer.length > 0 ? underPointer : rectIntersection(args);
};

/** Where the pointer is now, from where the drag started. */
const pointerOf = (e: DragMoveEvent | DragEndEvent) => {
  const start = e.activatorEvent as PointerEvent;
  return { x: start.clientX + e.delta.x, y: start.clientY + e.delta.y };
};

export function ProjectWorkspace() {
  const { project, plans, canEditContent, reloadPlans, reloadUsers } = useProject();
  const { user } = useAuth();
  // The Users tab, as on the projects page: for administrators of any project.
  const [administersProject, setAdministersProject] = useState(false);
  useEffect(() => {
    let current = true;
    api.projects.list().then(
      (all) => current && setAdministersProject(all.some((p) => p.canEdit)),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  const managesUsers = user?.isSystemAdmin || administersProject;
  const dockRef = useRef<DockviewApi | null>(null);
  const workspaceRef = useRef<{ id: string; version: number } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<PlanItemDragData | null>(null);
  // The project itself starts expanded until the user's saved state is loaded.
  const [viewState, setViewState] = useState<WorkspaceViewState>({
    expandedProjectIds: [project.id],
  });
  const viewStateRef = useRef(viewState);
  const { data: timelines, reload: reloadTimelines } = useLive(
    () => api.timelines.list(project.id),
    (c) => c.entityType === "timeline",
    [project.id],
  );
  const { data: wbsData, reload: reloadWBSProjects } = useLive(
    () => api.wbs.listProjects(project.id),
    (c) => c.entityType === "wbsProject",
    [project.id],
  );
  const wbsProjects = useMemo(
    () => [...(wbsData ?? [])].sort((a, b) => a.projectNumber - b.projectNumber),
    [wbsData],
  );
  const { data: networks, reload: reloadNetworks } = useLive(
    () => api.activityNetworks.list(project.id),
    (c) => c.entityType === "activityNetwork",
    [project.id],
  );
  const activityNetworks = useMemo(
    () => [...(networks ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [networks],
  );
  const { data: views, reload: reloadProductViews } = useLive(
    () => api.products.views(project.id),
    (c) => c.entityType === "productView",
    [project.id],
  );
  const productViews = useMemo(() => views ?? [], [views]);
  const { data: organizationData, reload: reloadOrganizations } = useLive(
    () => api.organizations.list(project.id),
    (c) => c.entityType === "organization",
    [project.id],
  );
  const organizations = useMemo(() => organizationData ?? [], [organizationData]);
  /** The organization dialog: undefined = closed, null = new organization. */
  const [organizationDialog, setOrganizationDialog] = useState<Organization | null | undefined>(
    undefined,
  );
  /** The product view dialog: undefined = closed; view null = new view (from `filter`). */
  const [viewDialog, setViewDialog] = useState<
    { view: ProductView | null; filter?: ProductViewFilter } | undefined
  >(undefined);
  const [creatingPlan, setCreatingPlan] = useState(false);
  /** The activity network dialog: undefined = closed, null = new network. */
  const [networkDialog, setNetworkDialog] = useState<ActivityNetwork | null | undefined>(undefined);
  /** The WBS dialog: undefined = closed, null = new WBS project. */
  const [wbsDialog, setWbsDialog] = useState<WBSProject | null | undefined>(undefined);
  const { data: pending } = useLive(
    () => api.changeRequests.pending(project.id, true),
    (c) => c.entityType === "changeRequest",
    [project.id],
  );

  const openPanel = useCallback<WorkspaceActions["openPanel"]>((kind, params, title) => {
    const dock = dockRef.current;
    if (!dock) return;
    const id = `${kind}:${JSON.stringify(params)}`;
    const existing = dock.getPanel(id);
    if (existing) existing.api.setActive();
    else dock.addPanel({ id, component: kind, params, title });
  }, []);
  const saveLayout = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const dock = dockRef.current;
      if (!dock) return;
      const input = {
        name: "Default",
        layout: dock.toJSON(),
        viewState: viewStateRef.current,
        version: workspaceRef.current?.version,
      };
      const save = workspaceRef.current
        ? api.workspaces.update(project.id, workspaceRef.current.id, input)
        : api.workspaces.create(project.id, input);
      save
        .then((w) => (workspaceRef.current = { id: w.id, version: w.version }))
        .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    }, SAVE_DELAY_MS);
  }, [project.id]);

  const setProjectExpanded = useCallback(
    (projectId: string, expanded: boolean) => {
      const ids = viewStateRef.current.expandedProjectIds.filter((id) => id !== projectId);
      viewStateRef.current = {
        ...viewStateRef.current,
        expandedProjectIds: expanded ? [...ids, projectId] : ids,
      };
      setViewState(viewStateRef.current);
      saveLayout();
    },
    [saveLayout],
  );
  const setMetricWidgets = useCallback(
    (metricWidgets: MetricWidget[]) => {
      viewStateRef.current = { ...viewStateRef.current, metricWidgets };
      setViewState(viewStateRef.current);
      saveLayout();
    },
    [saveLayout],
  );
  const setTaskPlanId = useCallback(
    (taskPlanId: string) => {
      if (viewStateRef.current.taskPlanId === taskPlanId) return;
      viewStateRef.current = { ...viewStateRef.current, taskPlanId };
      setViewState(viewStateRef.current);
      saveLayout();
    },
    [saveLayout],
  );
  const planChanged = useCallback((planId: string, oldName: string, newName: string | null) => {
    const dock = dockRef.current;
    if (!dock) return;
    for (const panel of [...dock.panels]) {
      if ((panel.params as { planId?: string } | undefined)?.planId !== planId) continue;
      if (newName === null) panel.api.close();
      else panel.api.setTitle(panel.title?.replace(oldName, newName) ?? newName);
    }
  }, []);
  /** A WBS was created, saved or deleted (null): refresh the list and its panel. */
  const wbsSaved = useCallback(
    (before: WBSProject | null, saved: WBSProject | null) => {
      setWbsDialog(undefined);
      void reloadWBSProjects();
      const dock = dockRef.current;
      if (before && dock) {
        const panel = dock.getPanel(`wbs:${JSON.stringify({ wbsProjectId: before.id })}`);
        if (saved === null) panel?.api.close();
        else panel?.api.setTitle(saved.name);
      }
      if (!before && saved) openPanel("wbs", { wbsProjectId: saved.id }, saved.name);
    },
    [reloadWBSProjects, openPanel],
  );
  const actions = useMemo(
    () => ({
      openPanel,
      expandedProjectIds: viewState.expandedProjectIds,
      setProjectExpanded,
      metricWidgets: viewState.metricWidgets ?? DEFAULT_METRIC_WIDGETS,
      setMetricWidgets,
      taskPlanId: viewState.taskPlanId ?? null,
      setTaskPlanId,
      planChanged,
      wbsProjects,
      reloadWBSProjects,
      editWBS: (wbs: WBSProject | null) => setWbsDialog(wbs),
      wbsChanged: wbsSaved,
      activityNetworks,
      editActivityNetwork: (network: ActivityNetwork) => setNetworkDialog(network),
      activityNetworkChanged: (networkId: string, name: string | null) => {
        void reloadNetworks();
        const panel = dockRef.current?.getPanel(`activityNetwork:${JSON.stringify({ networkId })}`);
        if (name === null) panel?.api.close();
        else panel?.api.setTitle(name);
      },
      productViews,
      editProductView: (view: ProductView | null, filter?: ProductViewFilter) =>
        setViewDialog({ view, ...(filter ? { filter } : {}) }),
      organizations,
      editOrganization: (organization: Organization | null) => setOrganizationDialog(organization),
    }),
    [
      openPanel,
      viewState,
      setProjectExpanded,
      setMetricWidgets,
      setTaskPlanId,
      planChanged,
      wbsProjects,
      reloadWBSProjects,
      wbsSaved,
      activityNetworks,
      reloadNetworks,
      productViews,
      organizations,
    ],
  );

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      dockRef.current = event.api;
      void (async () => {
        const [saved] = await api.workspaces.list(project.id).catch(() => []);
        if (saved) {
          workspaceRef.current = { id: saved.id, version: saved.version };
          if (saved.viewState) {
            viewStateRef.current = saved.viewState;
            setViewState(saved.viewState);
          }
          try {
            if (saved.layout)
              event.api.fromJSON(saved.layout as Parameters<DockviewApi["fromJSON"]>[0]);
          } catch {
            event.api.clear();
          }
        }
        if (event.api.panels.length === 0) {
          event.api.addPanel({
            id: "project:{}",
            component: "project",
            params: {},
            title: "Project",
          });
          const first = (await api.plans.list(project.id))[0];
          if (first)
            event.api.addPanel({
              id: `gantt:${JSON.stringify({ planId: first.id })}`,
              component: "gantt",
              params: { planId: first.id },
              title: first.name,
            });
        }
        event.api.onDidLayoutChange(saveLayout);
      })();
    },
    [project.id, saveLayout],
  );

  const createTimeline = async () => {
    const name = window.prompt("Timeline name", "Roadmap");
    if (!name) return;
    const start = startOfUnit(nowIso(), "months");
    try {
      const t = await api.timelines.create(project.id, {
        name,
        start,
        end: addCalendarUnits(start, 12, "months"),
        scale: "months",
        rows: [{ id: crypto.randomUUID(), name: "Row 1" }],
      });
      await reloadTimelines();
      openPanel("timeline", { timelineId: t.id }, t.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  /** Use a task in another plan (also of a subproject) for monitoring. */
  const monitorInPlan = async (item: PlanItemDragData, planId: string) => {
    if (!item.external) {
      // Only external tasks can be used in other plans (CLAUDE.md §4).
      if (!window.confirm(`Make '${item.name}' external so it can be monitored in other plans?`))
        return;
      const task = await api.items.get(item.itemId);
      await api.items.update(task.id, { version: task.version, ownership: "EXTERNAL" });
    }
    await api.items.addReference({ itemId: item.itemId, planId, linkType: "MONITOR" });
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const onDragStart = (e: DragStartEvent) =>
    setDragging((e.active.data.current as PlanItemDragData | undefined) ?? null);
  const onDragMove = (e: DragMoveEvent) => {
    const target = e.over?.data.current as
      TimelineDropData | PlanDropData | WBSDropData | undefined;
    highlightTimelineDrop(
      target?.type === "timeline" ? { timelineId: target.timelineId, point: pointerOf(e) } : null,
    );
    highlightWBSDrop(
      target?.type === "wbs" ? { wbsProjectId: target.wbsProjectId, point: pointerOf(e) } : null,
    );
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    highlightTimelineDrop(null);
    highlightWBSDrop(null);
    const item = e.active.data.current as PlanItemDragData | undefined;
    const target = e.over?.data.current as
      TimelineDropData | PlanDropData | WBSDropData | undefined;
    const fail = (err: unknown) => setError(err instanceof Error ? err.message : String(err));
    if (item?.type !== "plan-item") return;
    if (target?.type === "timeline")
      dropOnTimeline(target.timelineId, pointerOf(e), item).catch(fail);
    if (target?.type === "plan" && target.planId !== item.planId)
      void monitorInPlan(item, target.planId).then(() => setError(null), fail);
    if (target?.type === "wbs")
      void dropOnWBS(target.wbsProjectId, pointerOf(e), item).then(() => setError(null), fail);
  };
  const onDragCancel = () => {
    setDragging(null);
    highlightTimelineDrop(null);
    highlightWBSDrop(null);
  };

  return (
    <WorkspaceActionsContext.Provider value={actions}>
      <div className="pp-workspace">
        <PageHeader
          current="project"
          showUsers={managesUsers}
          projectName={project.name}
          onProfileSaved={() => void reloadUsers()}
        >
          <nav className="pp-topbar-menu" aria-label="Panels">
            <TopMenu icon="plan" label="Plans">
              {plans.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openPanel("gantt", { planId: p.id }, p.name)}
                >
                  {p.name}
                </button>
              ))}
              <button type="button" onClick={() => setCreatingPlan(true)}>
                + New plan…
              </button>
            </TopMenu>
            <TopMenu icon="timeline" label="Timelines">
              {timelines?.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => openPanel("timeline", { timelineId: t.id }, t.name)}
                >
                  {t.name}
                </button>
              ))}
              <button type="button" onClick={() => void createTimeline()}>
                + New timeline
              </button>
            </TopMenu>
            <TopMenu icon="wbs" label="WBS">
              {wbsProjects.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => openPanel("wbs", { wbsProjectId: w.id }, w.name)}
                >
                  {w.projectNumber} {w.name}
                </button>
              ))}
              {canEditContent ? (
                <button type="button" onClick={() => setWbsDialog(null)}>
                  + New WBS…
                </button>
              ) : (
                wbsProjects.length === 0 && <span className="pp-hint">No WBS yet.</span>
              )}
            </TopMenu>
            <TopMenu icon="activityNetwork" label="Activity networks">
              {activityNetworks.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => openPanel("activityNetwork", { networkId: n.id }, n.name)}
                >
                  {n.name}
                </button>
              ))}
              {canEditContent ? (
                <button type="button" onClick={() => setNetworkDialog(null)}>
                  + New activity network…
                </button>
              ) : (
                activityNetworks.length === 0 && (
                  <span className="pp-hint">No activity networks yet.</span>
                )
              )}
            </TopMenu>
            <TopMenu icon="products" label="Products">
              <button
                type="button"
                onClick={() => openPanel("products", { viewId: null }, "Products")}
              >
                All products
              </button>
              {productViews.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => openPanel("products", { viewId: v.id }, v.name)}
                >
                  {v.name}
                </button>
              ))}
              {canEditContent && (
                <button type="button" onClick={() => setViewDialog({ view: null })}>
                  + New product view…
                </button>
              )}
            </TopMenu>
            <TopMenu icon="organization" label="Organizations">
              {organizations.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => openPanel("organization", { organizationId: o.id }, o.name)}
                >
                  {o.name}
                </button>
              ))}
              {canEditContent ? (
                <button type="button" onClick={() => setOrganizationDialog(null)}>
                  + New organization…
                </button>
              ) : (
                organizations.length === 0 && <span className="pp-hint">No organizations yet.</span>
              )}
            </TopMenu>
            <TopButton
              icon="calendar"
              onClick={() => openPanel("calendar", { planIds: [] }, "Calendar")}
            >
              Calendar
            </TopButton>
            <TopButton icon="approvals" onClick={() => openPanel("approvals", {}, "Approvals")}>
              Approvals{pending?.length ? <span className="pp-count">{pending.length}</span> : null}
            </TopButton>
            <TopButton icon="report" onClick={() => openPanel("reports", {}, "Reports")}>
              Reports
            </TopButton>
            <TopButton icon="project" onClick={() => openPanel("project", {}, "Project")}>
              Project
            </TopButton>
            <TopButton icon="members" onClick={() => openPanel("members", {}, "Members")}>
              Members
            </TopButton>
          </nav>
        </PageHeader>
        <ErrorText error={error} />
        <DndContext
          sensors={sensors}
          collisionDetection={dropUnderPointer}
          onDragStart={onDragStart}
          onDragMove={onDragMove}
          onDragEnd={onDragEnd}
          onDragCancel={onDragCancel}
        >
          <div className="pp-dock">
            <DockviewReact
              components={components}
              defaultTabComponent={IconTab}
              rightHeaderActionsComponent={GroupActions}
              getTabContextMenuItems={tabMenuItems}
              onReady={onReady}
              theme={themeLight}
            />
          </div>
          <DragOverlay>
            {dragging ? <div className="pp-drag-chip">{dragging.name}</div> : null}
          </DragOverlay>
        </DndContext>
      </div>
      {creatingPlan && (
        <NewPlanDialog
          projectId={project.id}
          onClose={() => setCreatingPlan(false)}
          onCreated={(plan) => {
            setCreatingPlan(false);
            void reloadPlans();
            openPanel("gantt", { planId: plan.id }, plan.name);
          }}
        />
      )}
      {networkDialog !== undefined && (
        <ActivityNetworkDialog
          projectId={project.id}
          wbsProjects={wbsProjects}
          network={networkDialog}
          onClose={() => setNetworkDialog(undefined)}
          onChanged={(saved) => {
            const before = networkDialog;
            setNetworkDialog(undefined);
            if (before) actions.activityNetworkChanged(before.id, saved?.name ?? null);
            else if (saved) {
              void reloadNetworks();
              openPanel("activityNetwork", { networkId: saved.id }, saved.name);
            }
          }}
        />
      )}
      {viewDialog !== undefined && (
        <ProductViewDialog
          projectId={project.id}
          view={viewDialog.view}
          {...(viewDialog.filter ? { initialFilter: viewDialog.filter } : {})}
          onClose={() => setViewDialog(undefined)}
          onChanged={(saved) => {
            const before = viewDialog.view;
            setViewDialog(undefined);
            void reloadProductViews();
            const panel = before
              ? dockRef.current?.getPanel(`products:${JSON.stringify({ viewId: before.id })}`)
              : undefined;
            if (before && saved === null) panel?.api.close();
            else if (before && saved) panel?.api.setTitle(saved.name);
            else if (saved) openPanel("products", { viewId: saved.id }, saved.name);
          }}
        />
      )}
      {organizationDialog !== undefined && (
        <OrganizationDialog
          projectId={project.id}
          organization={organizationDialog}
          onClose={() => setOrganizationDialog(undefined)}
          onChanged={(saved) => {
            const before = organizationDialog;
            setOrganizationDialog(undefined);
            void reloadOrganizations();
            const panel = before
              ? dockRef.current?.getPanel(
                  `organization:${JSON.stringify({ organizationId: before.id })}`,
                )
              : undefined;
            if (before && saved === null) panel?.api.close();
            else if (before && saved) panel?.api.setTitle(saved.name);
            else if (saved) openPanel("organization", { organizationId: saved.id }, saved.name);
          }}
        />
      )}
      {wbsDialog !== undefined && (
        <WBSProjectDialog
          wbs={wbsDialog}
          projectId={project.id}
          nextNumber={Math.max(0, ...wbsProjects.map((w) => w.projectNumber)) + 1}
          onClose={() => setWbsDialog(undefined)}
          onChanged={(saved) => wbsSaved(wbsDialog, saved)}
        />
      )}
    </WorkspaceActionsContext.Provider>
  );
}
