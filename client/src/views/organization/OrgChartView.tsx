/**
 * Organization panel: one organization drawn by ar-graph-view as an org chart
 * (`org` layout): positions under the position they report to, assistants
 * beside the line down, and the 2nd and 3rd reporting lines as link layers
 * that can be hidden. Each position shows its holder's picture and name, its
 * title and its department (in the department's colour and style).
 *
 * The chart is display state: every change goes through the REST API and the
 * positions are then reloaded. Positions are added and moved from their ⋯
 * menu, by dragging one onto another, or in the form beside the chart.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import type { GraphEvents, GraphTemplates, GraphView, Id } from "ar-graph-view";
import { Graph } from "ar-graph-view/react";
import "ar-graph-view/graphview.css";
import {
  type CreatePositionInput,
  ORG_LAYOUT_LABELS,
  type OrgLayout,
  type OrgPosition,
  type ReportingLevel,
  type UUID,
  type UpdatePositionInput,
  connectorOf,
  lineLabelOf,
} from "@planning/shared";
import { api } from "../../api/client";
import { ErrorText } from "../../components/ui";
import { useLive, useProject } from "../../workspace/ProjectContext";
import { useWorkspaceActions } from "../../workspace/panels";
import {
  GRAPH_CONTROLS,
  NodeMenu,
  type NodeMenuItem,
  ResetLayoutButton,
  message,
  nodeMenuAt,
  onDeleteKey,
  useGraphSelection,
} from "../wbs/graphPanel";
import { DepartmentsDialog } from "./DepartmentsDialog";
import {
  LINE_LAYERS,
  levelOfLayer,
  orgGraphData,
  parseLineId,
  placeOf,
  hasRoute,
  withRoute,
  siblingsOf,
  subordinatesOf,
} from "./orgGraph";
import { PositionForm } from "./PositionForm";
import "../wbs/wbs.css";
import "./org.css";

/** Stable, so the chart is not redrawn on every render. */
const TEMPLATES: GraphTemplates = {
  node_class: (node) => (node.assistant ? "pp-org-position pp-org-assistant" : "pp-org-position"),
};

export function OrgChartView({ organizationId }: { organizationId: UUID }) {
  const { organizations, editOrganization } = useWorkspaceActions();
  const organization = organizations.find((o) => o.id === organizationId);
  const { users, canEditContent: canEdit, project } = useProject();
  const { data: positionData, reload } = useLive(
    () => api.organizations.positions(organizationId),
    (c) => c.entityType === "orgPosition" || c.entityType === "organization",
    [organizationId],
  );
  const { data: departmentData } = useLive(
    () => api.organizations.departments(organization?.projectId ?? project.id),
    (c) => c.entityType === "department",
    [organization?.projectId, project.id],
  );
  const positions = useMemo(() => positionData ?? [], [positionData]);
  const departments = useMemo(() => departmentData ?? [], [departmentData]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<{ nodeId: string; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  /** A just-created position: its form focuses the title for typing. */
  const [created, setCreated] = useState<string | null>(null);
  const titleFocused = useCallback(() => setCreated(null), []);
  const [editingDepartments, setEditingDepartments] = useState(false);
  /** Whether the 2nd and 3rd reporting lines are shown. Applied to the chart directly. */
  const [showLines, setShowLines] = useState(true);
  const showRef = useRef(showLines);
  const graphAreaRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef<GraphView | null>(null);

  // Redrawn only when what it shows changes (users carry pictures).
  const look = {
    connectors: organization?.connectors ?? {},
    lineLabels: organization?.lineLabels ?? {},
  };
  const lineLabel = (level: ReportingLevel) => lineLabelOf(organization, level);
  const lookKey = JSON.stringify([
    connectorOf(organization, 2),
    connectorOf(organization, 3),
    lineLabel(2),
    lineLabel(3),
  ]);
  const usersKey = JSON.stringify(users.map((u) => [u.id, u.displayName, u.picture ?? null]));
  const data = useMemo(
    () =>
      positionData && departmentData
        ? orgGraphData(positions, departments, users, showRef.current, canEdit, look)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [positionData, departmentData, usersKey, canEdit, lookKey],
  );
  const { selection, setSelection, edgeSelection, setEdgeSelection, select } = useGraphSelection(
    graphRef,
    data,
  );
  const selected = selection.length === 1 ? selection[0]! : null;

  /** Run a change, reload, then select the position it returns (if any). */
  const change = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await fn();
      await reload();
      if (next) select(next);
    } catch (err) {
      setError(message(err));
      await reload().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  const add = (input: CreatePositionInput) =>
    change(async () => {
      const p = await api.organizations.createPosition(organizationId, input);
      setCreated(p.id);
      return p.id;
    });
  const update = (p: OrgPosition, changes: Omit<UpdatePositionInput, "version">) =>
    change(async () => {
      await api.organizations.updatePosition(p.id, { version: p.version, ...changes });
      return p.id;
    });

  const levelLayout = (p: OrgPosition, level: number, layout: OrgLayout) =>
    change(async () => {
      const { changed } = await api.organizations.setLevelLayout(organizationId, { level, layout });
      setNotice(
        changed === 0
          ? `Level ${level} is already shown that way.`
          : `Level ${level}: ${changed} position(s) show their subordinates as '${ORG_LAYOUT_LABELS[layout]}'.`,
      );
      return p.id;
    });

  const remove = (p: OrgPosition) => {
    const subordinates = positions.filter((s) => s.parentId === p.id).length;
    const manager = positions.find((m) => m.id === p.parentId);
    const text =
      `Delete the position '${p.title}'?` +
      (subordinates
        ? ` Its ${subordinates} subordinate(s) will report to ${manager ? `'${manager.title}'` : "nobody (top of the organization)"}.`
        : "") +
      " This cannot be undone.";
    if (!window.confirm(text)) return;
    void change(async () => {
      await api.organizations.deletePosition(p.id);
      return p.parentId ?? undefined;
    });
  };

  const setLayers = (visible: boolean) => {
    showRef.current = visible;
    setShowLines(visible);
    for (const layer of Object.values(LINE_LAYERS))
      void graphRef.current?.setLayerVisible(layer, visible);
  };

  /** Draw a reporting line from a position: the user clicks the other manager. */
  const drawLine = (p: OrgPosition, level: ReportingLevel) => {
    if (!showRef.current) setLayers(true);
    setNotice(`Click the position '${p.title}' also reports to (${lineLabel(level)}).`);
    graphRef.current?.startLink(p.id, LINE_LAYERS[level]);
  };

  /** A line drawn by clicking: save it on the position it starts from. */
  const lineAdded = ({ edge }: GraphEvents["edge_added"]) => {
    const level = levelOfLayer(edge.layer);
    const p = positions.find((x) => x.id === String(edge.from));
    const managerId = String(edge.to);
    if (!level || !p) return;
    void update(p, {
      reportsTo: [...p.reportsTo.filter((l) => l.managerId !== managerId), { managerId, level }],
    });
  };

  /**
   * A reporting line's route changed in the graph: an end dragged around its
   * box, a segment or bend moved, or a handle double-clicked (an end faces
   * the other box again, a bend goes). Store the new route.
   */
  const lineUpdated = ({ edge_id, edge }: GraphEvents["edge_updated"]) => {
    const line = parseLineId(String(edge_id));
    const p = line && positions.find((x) => x.id === line.positionId);
    const old = p?.reportsTo.find((l) => l.managerId === line?.managerId);
    if (!p || !old) return;
    // Where the boxes stand, so the report keeps the bends at the same place relative to them.
    const box = (id: string) => {
      const b = graphRef.current?.getNodeBox(id);
      return b && { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const [a, b] = [box(p.id), box(old.managerId)];
    const next = withRoute(old, edge, a && b ? { x: b.x - a.x, y: b.y - a.y } : null);
    // Only the span changed (the boxes moved): nothing to store.
    const { span: _was, ...oldRoute } = old;
    const { span: _now, ...nextRoute } = next;
    if (JSON.stringify(nextRoute) === JSON.stringify(oldRoute)) return;
    // The line stays selected (no position is selected afterwards).
    void change(async () => {
      await api.organizations.updatePosition(p.id, {
        version: p.version,
        reportsTo: p.reportsTo.map((l) => (l.managerId === old.managerId ? next : l)),
      });
    });
  };

  /** The stored line of a parsed line id. */
  const lineOf = (l: { positionId: string; managerId: string }) =>
    positions
      .find((p) => p.id === l.positionId)
      ?.reportsTo.find((x) => x.managerId === l.managerId);
  const routed = (l: { positionId: string; managerId: string }) => hasRoute(lineOf(l));

  /** Route reporting lines automatically again: no bends, ends facing the other box. */
  const resetRoutes = (ids: string[]) =>
    void change(async () => {
      const lines = ids.map(parseLineId).filter((l) => l !== null);
      for (const positionId of new Set(lines.map((l) => l.positionId))) {
        const p = (await api.organizations.positions(organizationId)).find(
          (x) => x.id === positionId,
        );
        if (!p) continue;
        const reset = new Set(
          lines.filter((l) => l.positionId === positionId).map((l) => l.managerId),
        );
        await api.organizations.updatePosition(p.id, {
          version: p.version,
          reportsTo: p.reportsTo.map((l) => (reset.has(l.managerId) ? withRoute(l, null) : l)),
        });
      }
    });

  /** Remove reporting lines (the selected edges, or one from the form). */
  const removeLines = (ids: string[]) =>
    void change(async () => {
      const lines = ids.map(parseLineId).filter((l) => l !== null);
      for (const positionId of new Set(lines.map((l) => l.positionId))) {
        const p = (await api.organizations.positions(organizationId)).find(
          (x) => x.id === positionId,
        );
        if (!p) continue;
        const gone = new Set(
          lines.filter((l) => l.positionId === positionId).map((l) => l.managerId),
        );
        await api.organizations.updatePosition(p.id, {
          version: p.version,
          reportsTo: p.reportsTo.filter((l) => !gone.has(l.managerId)),
        });
      }
      setNotice(lines.length === 1 ? "The reporting line is removed." : "The lines are removed.");
    });

  /** A position dragged onto another: it now reports to that one. */
  const reparented = ({ node_id, parent }: GraphEvents["node_reparented"]) => {
    const p = positions.find((x) => x.id === String(node_id));
    if (!p) return;
    const parentId = parent === null ? null : String(parent);
    if (parentId === p.parentId) {
      void reload();
      return;
    }
    void update(p, { parentId, ...(parentId === null && { assistant: false }) });
  };

  const openMenu = (e: React.MouseEvent) => {
    if (!canEdit) return;
    const at = graphAreaRef.current && nodeMenuAt(e, graphAreaRef.current);
    if (at) setMenu(at);
  };

  const menuItems = (p: OrgPosition | undefined): NodeMenuItem[] => {
    if (!p) return [];
    const siblings = siblingsOf(positions, p.parentId);
    const place = placeOf(positions, p);
    const hasSubordinates = subordinatesOf(positions, p.id).length > 0;
    return [
      ...(p.assistant
        ? []
        : [
            {
              text: "Add subordinate",
              action: () => void add({ title: "New position", parentId: p.id }),
            },
            {
              text: "Add assistant",
              action: () => void add({ title: "Assistant", parentId: p.id, assistant: true }),
            },
          ]),
      {
        text: "Add position beside",
        action: () =>
          void add({
            title: "New position",
            parentId: p.parentId,
            assistant: p.assistant,
            sortOrder: place + 1,
          }),
      },
      ...(p.assistant
        ? []
        : (["tree", "list"] as const).map((layout, i) => ({
            text: `Subordinates as ${layout === "tree" ? "a tree" : "a list"}`,
            ...(i === 0 && { separated: true }),
            disabled: !hasSubordinates || (p.layout ?? "auto") === layout,
            action: () => void update(p, { layout }),
          }))),
      {
        text: "Move left",
        separated: true,
        disabled: place <= 1,
        action: () => void update(p, { sortOrder: place - 1 }),
      },
      {
        text: "Move right",
        disabled: place >= siblings.length,
        action: () => void update(p, { sortOrder: place + 1 }),
      },
      {
        text: p.assistant ? "Make a subordinate" : "Make an assistant",
        disabled: !p.assistant && (hasSubordinates || !p.parentId),
        action: () => void update(p, { assistant: !p.assistant }),
      },
      {
        text: `Add ${lineLabel(2)}…`,
        separated: true,
        action: () => drawLine(p, 2),
      },
      { text: `Add ${lineLabel(3)}…`, action: () => drawLine(p, 3) },
      { text: "Delete…", danger: true, separated: true, action: () => remove(p) },
    ];
  };

  if (!organization) return <p className="pp-hint pp-panel">This organization no longer exists.</p>;
  const selectedPosition = positions.find((p) => p.id === selected) ?? null;
  const selectedLines = edgeSelection.map(parseLineId).filter((l) => l !== null);
  const titleOf = (id: string) => positions.find((p) => p.id === id)?.title ?? "";

  return (
    <div className="pp-wbs pp-org">
      <div className="pp-wbs-main">
        <div className="pp-toolbar">
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => void add({ title: "New position" })}
                disabled={busy || !data}
                title="A position at the top of the organization"
              >
                + Position
              </button>
              <button
                type="button"
                onClick={() => setEditingDepartments(true)}
                title="Names, colours and styles of the project's departments"
              >
                Departments…
              </button>
              <button
                type="button"
                onClick={() => organization && editOrganization(organization)}
                title="Name, description and the look of the reporting lines"
              >
                Organization…
              </button>
            </>
          )}
          <button
            type="button"
            aria-pressed={showLines}
            onClick={() => setLayers(!showLines)}
            title={
              showLines
                ? "Hide the 2nd and 3rd reporting lines"
                : "Show the 2nd and 3rd reporting lines"
            }
          >
            Reporting lines
          </button>
          <ResetLayoutButton graphRef={graphRef} disabled={!data} />
          <span className="pp-org-legend" aria-label="Legend">
            <span className="pp-org-legend-line pp-org-legend-2" /> {lineLabel(2)}
            <span className="pp-org-legend-line pp-org-legend-3" /> {lineLabel(3)}
          </span>
          <span className="pp-hint">
            {canEdit
              ? "Select a position to edit it. Drag a position onto another to make it report there; its ⋯ menu has more."
              : "Select a position to see its details. Changing the organization needs the right to edit one of the project's plans."}
          </span>
        </div>
        <ErrorText error={error} />
        {notice && (
          <p className="pp-hint" role="status">
            {notice}
          </p>
        )}
        <div
          className={
            canEdit ? "pp-wbs-graph pp-org-graph" : "pp-wbs-graph pp-org-graph pp-wbs-readonly"
          }
          ref={graphAreaRef}
          data-testid="org-graph"
          onClickCapture={openMenu}
          onContextMenuCapture={openMenu}
          onKeyDown={(e) => {
            if (canEdit) onDeleteKey(e, edgeSelection, () => removeLines(edgeSelection));
          }}
        >
          {data && positions.length === 0 && (
            <p className="pp-hint pp-org-empty">
              {canEdit ? "No positions yet: add the first with + Position." : "No positions yet."}
            </p>
          )}
          {data && (
            <Graph
              ref={graphRef}
              data={data}
              templates={TEMPLATES}
              controls={GRAPH_CONTROLS}
              onNodeSelected={(ids: Id[]) => setSelection(ids.map(String))}
              onEdgeSelected={(ids: Id[]) => setEdgeSelection(ids.map(String))}
              onEdgeAdded={lineAdded}
              onEdgeUpdated={lineUpdated}
              onNodeReparented={reparented}
              onError={(err) => setError(message(err))}
              style={{ width: "100%", height: "100%" }}
            />
          )}
          {menu && (
            <NodeMenu
              x={menu.x}
              y={menu.y}
              onClose={closeMenu}
              items={menuItems(positions.find((p) => p.id === menu.nodeId))}
            />
          )}
        </div>
      </div>
      {!selectedPosition && selectedLines.length > 0 && (
        <aside className="pp-wbs-form" aria-label="Reporting lines">
          <header>
            <h3>{selectedLines.length === 1 ? "Reporting line" : "Reporting lines"}</h3>
            <button
              type="button"
              className="pp-icon-button"
              aria-label="Close"
              onClick={() => select(null)}
            >
              ×
            </button>
          </header>
          <ul className="pp-wbs-deps">
            {selectedLines.map((l) => (
              <li key={`${l.positionId}|${l.managerId}`}>
                {lineLabel(l.level)}:{" "}
                <button
                  type="button"
                  className="pp-link-button"
                  onClick={() => select(l.positionId)}
                >
                  {titleOf(l.positionId)}
                </button>{" "}
                reports also to{" "}
                <button
                  type="button"
                  className="pp-link-button"
                  onClick={() => select(l.managerId)}
                >
                  {titleOf(l.managerId)}
                </button>
              </li>
            ))}
          </ul>
          {canEdit && (
            <>
              <p className="pp-hint">
                Drag the round handles on a selected line's ends to move them around the boxes, and
                the handles on its segments to route it (on a straight or curved line, the dot in a
                segment's middle adds a bend). Double-click an end's handle to let it face the other
                box again, a bend's handle to remove the bend.
              </p>
              <div className="pp-row">
                <button
                  type="button"
                  disabled={busy || !selectedLines.some(routed)}
                  onClick={() => resetRoutes(edgeSelection)}
                  title="Route the line automatically again: no bends, both ends facing the other box"
                >
                  Reset route
                </button>
                <button
                  type="button"
                  className="pp-danger"
                  disabled={busy}
                  onClick={() => removeLines(edgeSelection)}
                >
                  Remove
                </button>
              </div>
            </>
          )}
        </aside>
      )}
      {selectedPosition && (
        <PositionForm
          key={`${selectedPosition.id}:${selectedPosition.version}`}
          position={selectedPosition}
          positions={positions}
          departments={departments}
          canEdit={canEdit}
          busy={busy}
          focusTitle={created === selectedPosition.id}
          onFocused={titleFocused}
          onSave={(changes) => void update(selectedPosition, changes)}
          onSelect={select}
          onDrawLine={(level) => drawLine(selectedPosition, level)}
          onLevelLayout={(level, layout) => void levelLayout(selectedPosition, level, layout)}
          onEditDepartments={() => setEditingDepartments(true)}
          onClose={() => select(null)}
          lineLabels={organization.lineLabels}
        />
      )}
      {editingDepartments && (
        <DepartmentsDialog
          projectId={organization.projectId}
          canEdit={canEdit}
          onClose={() => setEditingDepartments(false)}
        />
      )}
    </div>
  );
}
