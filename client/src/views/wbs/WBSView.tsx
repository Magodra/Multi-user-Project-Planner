/**
 * WBS panel: one WBS drawn by ar-graph-view as a top-down breakdown (the WBS
 * project on top), with the dependencies between elements as a layer that can
 * be shown or hidden. The tree is changed from each node's menu (add, move,
 * indent, outdent, link, delete); selecting an element shows a form to its
 * right to edit it and its dependencies. Tasks dragged from a plan onto a work
 * package are linked to it.
 *
 * The graph is display state: every change goes through the REST API and the
 * elements are then reloaded. The library's own editing menu is off.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import type { GraphEvents, GraphView, Id } from "ar-graph-view";
import { Graph } from "ar-graph-view/react";
import "ar-graph-view/graphview.css";
import type { UUID, WBSDependency, WBSNode } from "@planning/shared";
import { api } from "../../api/client";
import { ErrorText } from "../../components/ui";
import { useProject } from "../../workspace/ProjectContext";
import {
  type PlanItemDragData,
  type WBSDropData,
  useWorkspaceActions,
} from "../../workspace/panels";
import {
  GRAPH_CONTROLS,
  GRAPH_TEMPLATES,
  NodeMenu,
  type NodeMenuItem,
  ResetLayoutButton,
  message,
  nodeMenuAt,
  onDeleteKey,
  useGraphSelection,
} from "./graphPanel";
import {
  type ElementMoves,
  WBSDependencyForm,
  WBSElementForm,
  WBSProjectForm,
} from "./WBSElementForm";
import {
  DEPENDENCY_LAYER,
  type Placement,
  childrenOf,
  dropOn,
  indent,
  moveInOrder,
  neighbour,
  nextCode,
  nextSortOrder,
  outdent,
  placeAt,
  rootNodeId,
  toGraphData,
} from "./wbsGraph";
import "./wbs.css";

/** Help for the Link button (both graph panels). */
export const LINK_HELP =
  "Link the selected elements with Finish-to-Start dependencies, in the order selected (Ctrl+click selects several). With one selected: click the element that depends on it.";

/** Open WBS panels, for drops of plan tasks (ProjectWorkspace's dnd-kit handlers). */
const openWBS = new Map<
  string,
  { view: () => GraphView | null; elements: () => WBSNode[]; linked: (name: string) => void }
>();

/** Highlight the work package under the pointer while a task is dragged (null: none). */
export function highlightWBSDrop(
  target: { wbsProjectId: string; point: { x: number; y: number } } | null,
): void {
  for (const [id, handle] of openWBS) {
    const view = handle.view();
    if (!view) continue;
    const hit = target?.wbsProjectId === id ? view.targetAt(target.point.x, target.point.y) : null;
    const leaf = hit?.node_id != null && isWorkPackage(handle.elements(), String(hit.node_id));
    view.highlightTarget(leaf ? hit : null);
  }
}

/** Link a dropped task to the work package under the pointer. */
export async function dropOnWBS(
  wbsProjectId: string,
  point: { x: number; y: number },
  item: PlanItemDragData,
): Promise<void> {
  const handle = openWBS.get(wbsProjectId);
  const hit = handle?.view()?.targetAt(point.x, point.y);
  const nodeId = hit?.node_id == null ? null : String(hit.node_id);
  if (!handle || !nodeId) return;
  if (!isWorkPackage(handle.elements(), nodeId))
    throw new Error("Drop the task on a work package, not on a summary element.");
  await api.items.linkToWBSWorkPackage(item.itemId, nodeId);
  handle.linked(item.name);
}

const isWorkPackage = (elements: WBSNode[], id: string) =>
  elements.some((e) => e.id === id && e.isWorkPackage);

export function WBSView({ wbsProjectId }: { wbsProjectId: UUID }) {
  const { wbsProjects, wbsChanged } = useWorkspaceActions();
  const wbs = wbsProjects.find((w) => w.id === wbsProjectId);
  const [loaded, setLoaded] = useState<{
    elements: WBSNode[];
    dependencies: WBSDependency[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The node menu: which node, and where (relative to the graph area). */
  const [menu, setMenu] = useState<{ nodeId: string; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const titleFocused = useCallback(() => setCreated(null), []);
  /** A just-created element: its form focuses the title for typing. */
  const [created, setCreated] = useState<string | null>(null);
  /** Whether the dependencies layer is shown. Applied to the graph directly, not by a redraw. */
  const [showDependencies, setShowDependencies] = useState(true);
  const showRef = useRef(showDependencies);
  const graphAreaRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef<GraphView | null>(null);
  const elements = loaded?.elements ?? null;
  const elementsRef = useRef<WBSNode[]>([]);
  elementsRef.current = elements ?? [];

  const reload = useCallback(async () => {
    const [list, dependencies] = await Promise.all([
      api.wbs.getElementTree(wbsProjectId),
      api.wbs.dependencies(wbsProjectId),
    ]);
    setLoaded({ elements: list, dependencies });
  }, [wbsProjectId]);

  useEffect(() => {
    reload().catch((err: unknown) => setError(message(err)));
  }, [reload]);

  // Changes to this WBS by others (or in another panel) arrive live.
  const { onChange } = useProject();
  useEffect(
    () =>
      onChange((c) => {
        if (["wbsElement", "wbsProject", "wbsDependency"].includes(c.entityType))
          reload().catch(() => undefined);
      }),
    [onChange, reload],
  );

  // Drops of plan tasks onto this panel.
  const drop: WBSDropData = { type: "wbs", wbsProjectId };
  const { setNodeRef } = useDroppable({ id: `wbs:${wbsProjectId}`, data: drop });
  useEffect(() => {
    openWBS.set(wbsProjectId, {
      view: () => graphRef.current,
      elements: () => elementsRef.current,
      linked: (name) => setNotice(`'${name}' is linked to the work package.`),
    });
    return () => void openWBS.delete(wbsProjectId);
  }, [wbsProjectId]);

  const data = useMemo(
    () =>
      wbs && loaded
        ? toGraphData(wbs, loaded.elements, loaded.dependencies, showRef.current)
        : null,
    [wbs, loaded],
  );
  const { selection, setSelection, edgeSelection, setEdgeSelection, select } = useGraphSelection(
    graphRef,
    data,
  );
  const selected = selection.length === 1 ? selection[0]! : null;

  /** Run a change, reload, then select the element it returns (if any). */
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

  const list = elements ?? [];
  const dependencies = loaded?.dependencies ?? [];
  const add = (parentId: string | null, isWorkPackage: boolean, index?: number) =>
    change(async () => {
      const created = await api.wbs.createElement({
        wbsProjectId,
        parentId,
        isWorkPackage,
        title: isWorkPackage ? "New work package" : "New summary element",
        code: nextCode(list, parentId),
        description: "",
        sortOrder: nextSortOrder(list, parentId),
      });
      // A sibling goes right after the selected element.
      if (index !== undefined) {
        const withNew = [...list, created];
        await apply(placeAt(withNew, created, parentId, index));
      }
      setCreated(created.id);
      return created.id;
    });

  /** Add an element right after `element`, under the same parent. */
  const addSibling = (element: WBSNode) => {
    const parentId = element.parentId ?? null;
    const index = childrenOf(list, parentId).findIndex((e) => e.id === element.id);
    void add(parentId, element.isWorkPackage, index + 1);
  };

  /** Open the node menu from the ⋯ button or a right-click on a node. */
  const openMenu = (e: React.MouseEvent) => {
    const at = graphAreaRef.current && nodeMenuAt(e, graphAreaRef.current);
    if (at) setMenu(at);
  };

  const place = (placements: Placement[], id: string) =>
    change(async () => {
      await apply(placements);
      return id;
    });

  const remove = (element: WBSNode) => {
    const below = descendantsOf(list, element.id);
    const summaries = below.filter((e) => !e.isWorkPackage).length;
    const packages = below.length - summaries;
    const text = element.isWorkPackage
      ? `Delete the work package '${element.title}' from every WBS and activity network? Tasks linked to it are unlinked and its dependencies removed. This cannot be undone.`
      : `Delete the summary element '${element.title}' from this WBS` +
        (summaries ? `, with its ${summaries} summary sub-element(s)` : "") +
        "? Its dependencies are removed." +
        (packages
          ? ` The ${packages} work package(s) below it stay, at the top level of this WBS.`
          : "") +
        " This cannot be undone.";
    if (!window.confirm(text)) return;
    void change(async () => {
      await api.wbs.deleteElement(element.id);
      return element.parentId ?? (wbs ? rootNodeId(wbs) : undefined);
    });
  };

  const setLayer = (visible: boolean) => {
    showRef.current = visible;
    setShowDependencies(visible);
    void graphRef.current?.setLayerVisible(DEPENDENCY_LAYER, visible);
  };

  /** Link: chain the selected elements (FS), or with one, click the element that follows it. */
  const link = (ids: string[]) => {
    if (ids.length === 1) {
      if (!showRef.current) setLayer(true);
      setNotice(null);
      graphRef.current?.startLink(ids[0]!, DEPENDENCY_LAYER);
      return;
    }
    void change(async () => {
      const created = await api.wbs.linkElements(wbsProjectId, ids);
      if (!showRef.current) setLayer(true);
      setNotice(
        created.length
          ? `Added ${created.length} Finish-to-Start dependenc${created.length === 1 ? "y" : "ies"}.`
          : "These elements are already linked.",
      );
    });
  };

  /** A link drawn by clicking (after Link to…): save it as a Finish-to-Start dependency. */
  const linked = ({ edge }: GraphEvents["edge_added"]) =>
    void change(async () => {
      await api.wbs.addDependency(wbsProjectId, {
        fromElementId: String(edge.from),
        toElementId: String(edge.to),
        linkType: "FS",
      });
    });

  /**
   * A node dragged onto another (the library marks the target after a moment):
   * save the new place. The library has already moved it in its own model; the
   * reload redraws it from the server, also when the move is refused.
   */
  const reparented = ({ node_id, parent }: GraphEvents["node_reparented"]) => {
    const element = list.find((e) => e.id === String(node_id));
    if (!element) return;
    // The WBS node itself stands for the top level.
    const targetId = list.some((e) => e.id === String(parent)) ? String(parent) : null;
    void change(async () => {
      await apply(dropOn(list, element, targetId));
      return element.id;
    });
  };

  /** The moves open to an element (null: not possible), shared by the node menu and the form. */
  const movesOf = (element: WBSNode): ElementMoves => {
    const above = neighbour(list, element, -1);
    const move = (placements: () => Placement[]) => () => void place(placements(), element.id);
    return {
      up: above ? move(() => moveInOrder(list, element, -1)) : null,
      down: neighbour(list, element, 1) ? move(() => moveInOrder(list, element, 1)) : null,
      left: element.parentId ? move(() => outdent(list, element)) : null,
      right: above && !above.isWorkPackage ? move(() => indent(list, element)) : null,
    };
  };

  const nodeMenuItems = (element: WBSNode | undefined): NodeMenuItem[] => {
    if (!element) return [];
    const moves = movesOf(element);
    const children: NodeMenuItem[] = element.isWorkPackage
      ? []
      : [
          { text: "Add work package", action: () => void add(element.id, true) },
          { text: "Add summary element", action: () => void add(element.id, false) },
        ];
    return [
      ...children,
      { text: "Add sibling", action: () => addSibling(element) },
      { text: "Move up", disabled: !moves.up, separated: true, action: () => moves.up?.() },
      { text: "Move down", disabled: !moves.down, action: () => moves.down?.() },
      { text: "Indent", disabled: !moves.right, action: () => moves.right?.() },
      { text: "Outdent", disabled: !moves.left, action: () => moves.left?.() },
      { text: "Link to…", separated: true, action: () => link([element.id]) },
      { text: "Delete…", action: () => remove(element), danger: true },
    ];
  };

  if (!wbs) return <p className="pp-hint pp-panel">This WBS no longer exists.</p>;
  const selectedElement = list.find((e) => e.id === selected) ?? null;
  const linkable = selection.filter((id) => list.some((e) => e.id === id));

  const selectedDependencies = dependencies.filter((d) => edgeSelection.includes(d.id));
  /** Delete the selected dependencies (form button or the Delete key). */
  const deleteDependencies = (list: WBSDependency[]) =>
    void change(async () => {
      for (const d of list) await api.wbs.deleteDependency(d.id);
      setNotice(
        list.length === 1
          ? "The dependency is deleted."
          : `${list.length} dependencies are deleted.`,
      );
    });

  return (
    <div className="pp-wbs">
      <div className="pp-wbs-main">
        <div className="pp-toolbar">
          <button
            type="button"
            onClick={() => void add(null, true)}
            disabled={busy || !elements}
            title="A work package: in every WBS and activity network of the project"
          >
            + Work package
          </button>
          <button
            type="button"
            onClick={() => void add(null, false)}
            disabled={busy || !elements}
            title="A summary element: groups elements in this WBS only"
          >
            + Summary
          </button>
          <button
            type="button"
            onClick={() => link(linkable)}
            disabled={busy || linkable.length === 0}
            title={LINK_HELP}
          >
            Link
          </button>
          <button
            type="button"
            aria-pressed={showDependencies}
            onClick={() => setLayer(!showDependencies)}
            title={showDependencies ? "Hide the dependencies" : "Show the dependencies"}
          >
            Dependencies
          </button>
          <ResetLayoutButton graphRef={graphRef} disabled={!data} />
          <span className="pp-hint">
            Select an element to edit it. Drag an element onto a summary element to put it under it,
            or onto a work package to put it after it; its ⋯ menu has more. Drag tasks from a plan
            onto a work package to link them.
          </span>
        </div>
        <ErrorText error={error} />
        {notice && (
          <p className="pp-hint" role="status">
            {notice}
          </p>
        )}
        <div
          className="pp-wbs-graph"
          ref={(el) => {
            setNodeRef(el);
            graphAreaRef.current = el;
          }}
          data-testid="wbs-graph"
          onClickCapture={openMenu}
          onContextMenuCapture={openMenu}
          onKeyDown={(e) =>
            onDeleteKey(e, edgeSelection, () => deleteDependencies(selectedDependencies))
          }
        >
          {data && (
            <Graph
              ref={graphRef}
              data={data}
              templates={GRAPH_TEMPLATES}
              controls={GRAPH_CONTROLS}
              onNodeSelected={(ids: Id[]) => setSelection(ids.map(String))}
              onEdgeSelected={(ids: Id[]) => setEdgeSelection(ids.map(String))}
              onEdgeAdded={linked}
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
              items={
                menu.nodeId === rootNodeId(wbs)
                  ? [
                      { text: "Add work package", action: () => void add(null, true) },
                      { text: "Add summary element", action: () => void add(null, false) },
                    ]
                  : nodeMenuItems(list.find((el) => el.id === menu.nodeId))
              }
            />
          )}
        </div>
      </div>
      {selected === rootNodeId(wbs) && (
        <WBSProjectForm
          key={`${wbs.id}:${wbs.version}`}
          wbs={wbs}
          busy={busy}
          onSave={(input) =>
            void change(async () => {
              const saved = await api.wbs.updateProject(wbs.id, { ...input, version: wbs.version });
              wbsChanged(wbs, saved);
            })
          }
          onDelete={() => {
            if (
              !window.confirm(
                `Delete the WBS '${wbs.name}' with its summary elements and their dependencies? The work packages stay in the other WBSes. This cannot be undone.`,
              )
            )
              return;
            void change(async () => {
              await api.wbs.deleteProject(wbs.id);
              wbsChanged(wbs, null);
            });
          }}
          onAdd={(isWorkPackage) => void add(null, isWorkPackage)}
          onClose={() => select(null)}
        />
      )}
      {!selectedElement && selectedDependencies.length > 0 && (
        <WBSDependencyForm
          dependencies={selectedDependencies}
          elements={list}
          busy={busy}
          onSelectElement={select}
          onUpdate={(d, patch) =>
            void change(async () => {
              await api.wbs.updateDependency(d.id, { version: d.version, ...patch });
            })
          }
          onDelete={deleteDependencies}
          onClose={() => select(null)}
        />
      )}
      {selectedElement && (
        <WBSElementForm
          key={`${selectedElement.id}:${selectedElement.version}:${selectedElement.placementVersion}`}
          element={selectedElement}
          elements={list}
          dependencies={dependencies}
          busy={busy}
          onSave={(input) =>
            change(async () => {
              await api.wbs.updateElement(selectedElement.id, {
                version: selectedElement.version,
                wbsProjectId,
                placementVersion: selectedElement.placementVersion,
                ...input,
              });
            })
          }
          focusTitle={created === selectedElement.id}
          onFocused={titleFocused}
          onSelectElement={select}
          onLink={() => link([selectedElement.id])}
          onUpdateDependency={(d, patch) =>
            void change(async () => {
              await api.wbs.updateDependency(d.id, { version: d.version, ...patch });
            })
          }
          onRemoveDependency={(d) =>
            void change(async () => {
              await api.wbs.deleteDependency(d.id);
            })
          }
          onAddChild={(isWorkPackage) => void add(selectedElement.id, isWorkPackage)}
          moves={movesOf(selectedElement)}
          onClose={() => select(null)}
        />
      )}
    </div>
  );
}

/** Save placements one by one (each element keeps its own version). */
async function apply(placements: Placement[]): Promise<void> {
  for (const p of placements)
    await api.wbs.updateElement(p.element.id, {
      version: p.element.version,
      wbsProjectId: p.element.wbsProjectId,
      placementVersion: p.element.placementVersion,
      parentId: p.parentId,
      sortOrder: p.sortOrder,
      ...(p.code ? { code: p.code } : {}),
    });
}

function descendantsOf(elements: WBSNode[], id: string): WBSNode[] {
  return elements
    .filter((e) => e.parentId === id)
    .flatMap((c) => [c, ...descendantsOf(elements, c.id)]);
}
