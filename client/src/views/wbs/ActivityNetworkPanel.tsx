/**
 * Activity Network panel: the work packages of one WBS (or of every WBS in the
 * project) as nodes and the WBS dependencies as edges, drawn by ar-graph-view.
 * Summary elements that take part in a dependency are shown too.
 *
 * Dependencies are added here as in the WBS panel (Link, or Link to… in a
 * node's menu), and selecting an element shows the same form to edit it and
 * its dependencies. Everything is saved through the REST API and reloaded.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import type { GraphEvents, GraphView, Id } from "ar-graph-view";
import { Graph } from "ar-graph-view/react";
import "ar-graph-view/graphview.css";
import { type UUID, type WBSDependency, type WBSNode, masterFirst } from "@planning/shared";
import { api } from "../../api/client";
import { ErrorText } from "../../components/ui";
import { useLive, useProject } from "../../workspace/ProjectContext";
import { useWorkspaceActions } from "../../workspace/panels";
import {
  ResetLayoutButton,
  GRAPH_CONTROLS,
  GRAPH_TEMPLATES,
  NodeMenu,
  message,
  nodeMenuAt,
  onDeleteKey,
  useGraphSelection,
} from "./graphPanel";
import { LINK_HELP } from "./WBSView";
import { WBSDependencyForm, WBSElementForm } from "./WBSElementForm";
import { networkGraphData } from "./wbsGraph";
import "./wbs.css";

export function ActivityNetworkPanel({ networkId }: { networkId: UUID }) {
  const { wbsProjects, activityNetworkChanged } = useWorkspaceActions();
  const { canEditContent: canEdit } = useProject();
  const [localError, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<{ nodeId: string; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const graphAreaRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef<GraphView | null>(null);

  // The network itself, reloaded when it changes (live, also by others).
  const { data: network, error: loadError } = useLive(
    () => api.activityNetworks.get(networkId),
    (c) => c.entityType === "activityNetwork" && c.entityId === networkId,
    [networkId],
  );

  // The network's WBS, or every WBS of the project for a project-wide network: the master first,
  // as each work package is shown once, with its code in the first.
  const scope = network?.wbsProjectId
    ? wbsProjects.filter((w) => w.id === network.wbsProjectId)
    : masterFirst(wbsProjects);
  const scopeKey = network ? scope.map((w) => w.id).join(",") : null;

  // Their elements and dependencies, reloaded when a WBS changes: new elements appear at once.
  const {
    data: content,
    error: contentError,
    reload,
  } = useLive(
    async (): Promise<{ elements: WBSNode[]; dependencies: WBSDependency[] } | null> => {
      if (scopeKey === null) return null;
      const ids = scopeKey ? scopeKey.split(",") : [];
      const parts = await Promise.all(
        ids.map((id) => Promise.all([api.wbs.getElementTree(id), api.wbs.dependencies(id)])),
      );
      // Work packages and project-wide dependencies are in every WBS: keep each once.
      return {
        elements: uniqueById(parts.flatMap(([elements]) => elements)),
        dependencies: uniqueById(parts.flatMap(([, dependencies]) => dependencies)),
      };
    },
    (c) => ["wbsElement", "wbsProject", "wbsDependency"].includes(c.entityType),
    [scopeKey],
  );
  const error = localError ?? loadError ?? contentError;
  const elements = useMemo(() => content?.elements ?? [], [content]);
  const dependencies = useMemo(() => content?.dependencies ?? [], [content]);

  const data = useMemo(
    () => (content ? networkGraphData(content.elements, content.dependencies) : null),
    [content],
  );
  const { selection, setSelection, edgeSelection, setEdgeSelection, select } = useGraphSelection(
    graphRef,
    data,
  );
  const shown = new Set(data?.nodes.map((n) => String(n.id)) ?? []);
  const selected = selection.length === 1 ? selection[0]! : null;
  const selectedElement = elements.find((e) => e.id === selected) ?? null;

  /** Run a change, then reload (a failed one too: it drops a link drawn in the graph). */
  const change = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(message(err));
    } finally {
      await reload();
      setBusy(false);
    }
  };

  /**
   * The WBS to save a dependency in: a summary element's own WBS, since summary
   * elements are linked only within their WBS. Work packages are in every WBS.
   */
  const wbsOf = (ids: string[]): string => {
    const nodes = ids.map((id) => elements.find((e) => e.id === id));
    const owners = new Set(nodes.filter((e) => e && !e.isWorkPackage).map((e) => e!.wbsProjectId));
    if (owners.size > 1) throw new Error("Summary elements of different WBSes cannot be linked.");
    const [only] = owners.size ? owners : new Set(nodes.map((e) => e?.wbsProjectId));
    if (!only) throw new Error("The element is not in this activity network.");
    return only;
  };

  /** Link: chain the selected elements (FS), or with one, click the element that follows it. */
  const link = (ids: string[]) => {
    if (ids.length === 1) {
      setNotice(null);
      graphRef.current?.startLink(ids[0]!);
      return;
    }
    void change(async () => {
      const created = await api.wbs.linkElements(wbsOf(ids), ids);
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
      const [fromElementId, toElementId] = [String(edge.from), String(edge.to)];
      await api.wbs.addDependency(wbsOf([fromElementId, toElementId]), {
        fromElementId,
        toElementId,
        linkType: "FS",
      });
    });

  const remove = async () => {
    if (!network) return;
    if (!window.confirm(`Delete the activity network '${network.name}'? This cannot be undone.`))
      return;
    try {
      await api.activityNetworks.delete(network.id);
      activityNetworkChanged(network.id, null);
    } catch (err) {
      setError(message(err));
    }
  };

  const openMenu = (e: React.MouseEvent) => {
    if (!canEdit) return;
    const at = graphAreaRef.current && nodeMenuAt(e, graphAreaRef.current);
    if (at) setMenu(at);
  };

  const linkable = selection.filter((id) => shown.has(id));
  const scopeName = network?.wbsProjectId
    ? (scope[0]?.name ?? "a deleted WBS")
    : "all WBS of the project";
  const shownDependencies = dependencies.filter(
    (d) => shown.has(d.fromElementId) && shown.has(d.toElementId),
  ).length;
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
          {canEdit && (
            <button
              type="button"
              onClick={() => link(linkable)}
              disabled={busy || linkable.length === 0}
              title={LINK_HELP}
            >
              Link
            </button>
          )}
          <ResetLayoutButton graphRef={graphRef} disabled={!data} />
          <span className="pp-hint">
            {network
              ? `Work packages of ${scopeName}; ${shownDependencies} dependenc${shownDependencies === 1 ? "y" : "ies"}.`
              : "Loading…"}
          </span>
          <span className="pp-spacer" />
          {canEdit && (
            <button
              type="button"
              className="pp-danger"
              onClick={() => void remove()}
              disabled={!network}
            >
              Delete network
            </button>
          )}
        </div>
        {network?.description && <p className="pp-hint">{network.description}</p>}
        <ErrorText error={error} />
        {notice && (
          <p className="pp-hint" role="status">
            {notice}
          </p>
        )}
        {data && data.nodes.length === 0 && (
          <p className="pp-hint">No work packages yet: add elements to the WBS first.</p>
        )}
        <div
          className={canEdit ? "pp-wbs-graph" : "pp-wbs-graph pp-wbs-readonly"}
          ref={graphAreaRef}
          onClickCapture={openMenu}
          onContextMenuCapture={openMenu}
          onKeyDown={(e) => {
            if (canEdit)
              onDeleteKey(e, edgeSelection, () => deleteDependencies(selectedDependencies));
          }}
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
              onError={(err) => setError(message(err))}
              style={{ width: "100%", height: "100%" }}
            />
          )}
          {menu && (
            <NodeMenu
              x={menu.x}
              y={menu.y}
              onClose={closeMenu}
              items={[{ text: "Link to…", action: () => link([menu.nodeId]) }]}
            />
          )}
        </div>
      </div>
      {!selectedElement && selectedDependencies.length > 0 && (
        <WBSDependencyForm
          dependencies={selectedDependencies}
          canEdit={canEdit}
          elements={elements}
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
          key={`${selectedElement.id}:${selectedElement.version}`}
          element={selectedElement}
          elements={elements}
          dependencies={dependencies}
          canEdit={canEdit}
          busy={busy}
          onSave={(input) =>
            void change(async () => {
              await api.wbs.updateElement(selectedElement.id, {
                version: selectedElement.version,
                wbsProjectId: selectedElement.wbsProjectId,
                ...input,
              });
            })
          }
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
          onClose={() => select(null)}
        />
      )}
    </div>
  );
}

function uniqueById<T extends { id: string }>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((x) => !seen.has(x.id) && Boolean(seen.add(x.id)));
}
