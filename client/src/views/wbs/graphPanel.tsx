/**
 * What the WBS and Activity Network panels share around their ar-graph-view
 * graph: node classes, the node menu (⋯ button or right-click) and keeping the
 * user's viewport and selection when the graph is redrawn with new data.
 */
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GraphTemplates, GraphView } from "ar-graph-view";
import type { WBSNodeKind } from "./wbsGraph";

/** Stable, so the graph is not redrawn on every render. */
export const GRAPH_TEMPLATES: GraphTemplates = {
  node_class: (node) => `pp-wbs-${(node.kind as WBSNodeKind | undefined) ?? "package"}`,
};
/** The library's own editing menu is off: every change goes through the REST API. */
export const GRAPH_CONTROLS = { menu: false, zoom: true, layers: false };

/**
 * The selected nodes (in the order the user selected, Ctrl+click adds), the
 * selected edges and the viewport, kept when `data` is redrawn. `select(id)`
 * selects one node now or, if it is not drawn yet, after the next redraw, and
 * brings it into view.
 */
export function useGraphSelection(graphRef: RefObject<GraphView | null>, data: unknown) {
  const [selection, setSelection] = useState<string[]>([]);
  const [edgeSelection, setEdgeSelection] = useState<string[]>([]);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const edgeSelectionRef = useRef(edgeSelection);
  edgeSelectionRef.current = edgeSelection;
  const viewport = useRef<ReturnType<GraphView["getViewport"]> | null>(null);
  const pending = useRef<string | null>(null);

  // Before the graph parses new data (in its own passive effect): note the viewport.
  useLayoutEffect(() => {
    viewport.current = graphRef.current?.getViewport() ?? null;
  }, [graphRef, data]);

  // After it: restore the viewport and the selection.
  useEffect(() => {
    const view = graphRef.current;
    if (!view || !data) return;
    if (viewport.current) view.setViewport(viewport.current);
    const ids = pending.current ? [pending.current] : selectionRef.current;
    pending.current = null;
    const drawn = ids.filter((id) => view.getNode(id));
    drawn.forEach((id, i) => view.select(id, i > 0));
    if (drawn.length !== ids.length) setSelection(drawn);
    if (drawn.length === 1) bringIntoView(view, drawn[0]!);
    // Edges (a deleted one is gone from the data).
    const edges = edgeSelectionRef.current.filter((id) => view.getEdge(id));
    if (drawn.length === 0) edges.forEach((id, i) => view.selectEdge(id, i > 0));
    if (edges.length !== edgeSelectionRef.current.length || drawn.length > 0)
      setEdgeSelection(drawn.length > 0 ? [] : edges);
  }, [graphRef, data]);

  const select = useCallback(
    (id: string | null) => {
      const view = graphRef.current;
      if (id === null) {
        view?.clearSelection();
        setSelection([]);
        setEdgeSelection([]);
        return;
      }
      setSelection([id]);
      setEdgeSelection([]);
      if (view?.getNode(id)) {
        view.select(id);
        bringIntoView(view, id);
      } else pending.current = id;
    },
    [graphRef],
  );

  return { selection, setSelection, edgeSelection, setEdgeSelection, select };
}

/** Center on a node if it lies outside the visible area. */
function bringIntoView(view: GraphView, id: string): void {
  const box = view.getNodeBox(id)?.client;
  const area = view.root.getBoundingClientRect();
  const visible =
    box &&
    box.x >= area.left &&
    box.y >= area.top &&
    box.x + box.width <= area.right &&
    box.y + box.height <= area.bottom;
  if (!visible) view.centerOn(id);
}

/**
 * The node a ⋯ button click or a right-click is on, and where to open its menu
 * (relative to `area`). Null for other clicks, which the graph handles.
 */
export function nodeMenuAt(
  e: React.MouseEvent,
  area: HTMLElement,
): { nodeId: string; x: number; y: number } | null {
  const target = e.target as Element;
  const nodeEl = target.closest<HTMLElement>(".grv-node");
  const fromButton = target.closest(".pp-wbs-node-menu");
  if (!nodeEl?.dataset.id || (e.type === "click" && !fromButton)) return null;
  e.preventDefault();
  e.stopPropagation(); // capture phase: the graph neither selects nor opens its own menu
  const box = area.getBoundingClientRect();
  const anchor = (fromButton ?? nodeEl).getBoundingClientRect();
  return {
    nodeId: nodeEl.dataset.id,
    x: (fromButton ? anchor.right : e.clientX) - box.left,
    y: (fromButton ? anchor.bottom : e.clientY) - box.top,
  };
}

/** Delete or Backspace in the graph (not in a field): delete the selected edges. */
export function onDeleteKey(e: React.KeyboardEvent, edges: string[], remove: () => void): void {
  const target = e.target as HTMLElement;
  if (e.key !== "Delete" && e.key !== "Backspace") return;
  if (edges.length === 0 || target.closest("input, textarea, select, [contenteditable]")) return;
  e.preventDefault();
  remove();
}

export interface NodeMenuItem {
  text: string;
  action(): void;
  danger?: boolean;
  disabled?: boolean;
  /** Draw a line above this item. */
  separated?: boolean;
}

/** A node's menu, at the ⋯ button or the right-click; closes on choice, outside click or Esc. */
export function NodeMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: NodeMenuItem[];
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="pp-wbs-menu" role="menu" style={{ left: x, top: y }}>
      {items.map((item) => (
        <button
          key={item.text}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          className={
            [item.danger && "pp-danger", item.separated && "pp-wbs-menu-separated"]
              .filter(Boolean)
              .join(" ") || undefined
          }
          onClick={() => {
            onClose();
            item.action();
          }}
        >
          {item.text}
        </button>
      ))}
    </div>
  );
}

export const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * "Reset layout": puts nodes the user dragged aside back where the layout
 * places them, and fits the graph in the panel. Display state only.
 */
export function ResetLayoutButton({
  graphRef,
  disabled,
}: {
  graphRef: RefObject<GraphView | null>;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title="Put moved nodes back in their place and fit the graph in the panel"
      onClick={() => {
        const view = graphRef.current;
        if (!view) return;
        void view
          .resetLayout()
          .catch(() => false)
          .then(() => view.fit());
      }}
    >
      Reset layout
    </button>
  );
}
