/**
 * An activity network as a figure: elements in columns from left to right,
 * each after its predecessors, joined by the dependencies. Elements without
 * dependencies are listed below.
 */
import { COLORS, type Drawing, type Shape, textWidth } from "./document.js";
import { BOX_HEIGHT, type BoxNode, elementBox } from "./elementBox.js";

export type NetworkNode = BoxNode;

export interface NetworkEdge {
  from: string;
  to: string;
  /** E.g. "FS+2d". */
  label: string;
}

const SIZE = 8;
const NODE_HEIGHT = BOX_HEIGHT;
const ROW_GAP = 12;
/** Between the columns: room for the links and their labels. */
const COLUMN_GAP = 48;
const MIN_WIDTH = 84;
const MAX_WIDTH = 150;

/** A node in a column, or the place where a link passes the column (`node` null). */
interface Cell {
  node: NetworkNode | null;
  column: number;
  height: number;
  /** Middle. */
  y: number;
  /** Neighbours in the columns before and after. */
  before: Cell[];
  after: Cell[];
}

const byCode = (a: NetworkNode, b: NetworkNode) =>
  a.code.localeCompare(b.code, "en", { numeric: true }) ||
  a.title.localeCompare(b.title, "en") ||
  a.id.localeCompare(b.id);

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** The column of each linked node: after all its predecessors, and close to its successors. */
function columnsOf(nodes: NetworkNode[], edges: NetworkEdge[]): Map<string, number> {
  const predecessors = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  const successors = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    predecessors.get(e.to)!.push(e.from);
    successors.get(e.from)!.push(e.to);
  }
  const column = new Map<string, number>();
  const open = new Set<string>();
  const visit = (id: string): number => {
    const known = column.get(id);
    if (known !== undefined) return known;
    open.add(id);
    // The links of several WBSes together may form a loop: it is cut where it closes.
    const before = predecessors.get(id)!.filter((p) => !open.has(p));
    const at = Math.max(-1, ...before.map(visit)) + 1;
    open.delete(id);
    column.set(id, at);
    return at;
  };
  for (const n of nodes) visit(n.id);
  for (const n of nodes) {
    const next = successors.get(n.id)!.map((s) => column.get(s)!);
    if (predecessors.get(n.id)!.length === 0 && next.length > 0)
      column.set(n.id, Math.max(0, Math.min(...next) - 1));
  }
  return column;
}

/** Give the cells of a column the heights they want, in their order and without overlap. */
function settle(cells: Cell[], wanted: (c: Cell) => number): void {
  const goals = cells.map(wanted);
  cells.forEach((c, i) => {
    const above = cells[i - 1];
    c.y = above
      ? Math.max(goals[i]!, above.y + (above.height + c.height) / 2 + ROW_GAP)
      : goals[i]!;
  });
  const shift = mean(cells.map((c, i) => goals[i]! - c.y));
  for (const c of cells) c.y += shift;
}

/** The network, at least `width` wide; wider with many columns (the PDF then scales it down). */
export function networkDrawing(
  label: string,
  allNodes: NetworkNode[],
  allEdges: NetworkEdge[],
  width: number,
): Drawing {
  const ids = new Set(allNodes.map((n) => n.id));
  const edges = allEdges
    .filter((e) => ids.has(e.from) && ids.has(e.to))
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const linkedIds = new Set(edges.flatMap((e) => [e.from, e.to]));
  const sorted = [...allNodes].sort(byCode);
  const linked = sorted.filter((n) => linkedIds.has(n.id));
  const single = sorted.filter((n) => !linkedIds.has(n.id));

  const column = columnsOf(linked, edges);
  const count = Math.max(0, ...column.values()) + 1;
  const columns: Cell[][] = Array.from({ length: count }, () => []);
  const cells = new Map<string, Cell>();
  const cell = (node: NetworkNode | null, at: number): Cell => {
    const c: Cell = {
      node,
      column: at,
      height: node ? NODE_HEIGHT : 4,
      y: 0,
      before: [],
      after: [],
    };
    columns[at]!.push(c);
    return c;
  };
  for (const n of linked) cells.set(n.id, cell(n, column.get(n.id)!));
  // A link over several columns gets a place in those between, so it passes beside their nodes.
  const routes = edges.map((e) => {
    const from = column.get(e.from)!;
    const to = column.get(e.to)!;
    const path = [cells.get(e.from)!];
    for (let at = from + 1; at < to; at++) path.push(cell(null, at));
    path.push(cells.get(e.to)!);
    if (to > from)
      path.slice(1).forEach((next, i) => {
        path[i]!.after.push(next);
        next.before.push(path[i]!);
      });
    return { path, label: e.label };
  });

  // Order each column by its neighbours' places, back and forth, so fewer links cross.
  const place = new Map<Cell, number>();
  const number = (list: Cell[]) => list.forEach((c, i) => place.set(c, i));
  columns.forEach(number);
  const order = (list: Cell[], side: "before" | "after") => {
    const rank = new Map(
      list.map((c) => [
        c,
        c[side].length > 0 ? mean(c[side].map((o) => place.get(o)!)) : place.get(c)!,
      ]),
    );
    list.sort((a, b) => rank.get(a)! - rank.get(b)! || place.get(a)! - place.get(b)!);
    number(list);
  };
  for (let round = 0; round < 6; round++) {
    for (const list of columns.slice(1)) order(list, "before");
    for (const list of columns.slice(0, -1).reverse()) order(list, "after");
  }
  // Then straighten the links.
  for (const list of columns) if (list.length > 0) settle(list, () => 0);
  for (let round = 0; round < 8; round++) {
    const side = round % 2 === 0 ? "before" : "after";
    for (const list of side === "before" ? columns : [...columns].reverse())
      if (list.length > 0)
        settle(list, (c) => (c[side].length > 0 ? mean(c[side].map((o) => o.y)) : c.y));
  }
  const top = Math.min(0, ...columns.flat().map((c) => c.y - c.height / 2));
  for (const c of columns.flat()) c.y += 2 - top;

  const nodeWidth = Math.min(
    MAX_WIDTH,
    Math.max(MIN_WIDTH, (width - 2 - COLUMN_GAP * (count - 1)) / count),
  );
  const step = nodeWidth + COLUMN_GAP;
  const shapes: Shape[] = [];
  const labels: Shape[] = [];
  for (const { path, label: text } of routes) {
    const left = (c: Cell) => 1 + c.column * step;
    const points = path.flatMap((c, i): [number, number][] => {
      const x = left(c);
      if (i === 0) return [[x + nodeWidth, c.y]];
      // The line ends at the arrow.
      if (i === path.length - 1) return [[x - 5, c.y]];
      return [
        [x, c.y],
        [x + nodeWidth, c.y],
      ];
    });
    const end = path.at(-1)!;
    const x = left(end);
    shapes.push(
      { type: "line", points, stroke: COLORS.muted, width: 0.9 },
      {
        type: "polygon",
        points: [
          [x, end.y],
          [x - 6, end.y - 3],
          [x - 6, end.y + 3],
        ],
        fill: COLORS.muted,
      },
    );
    // In the gap before the successor, on the line.
    const [a, b] = [points.at(-2)!, points.at(-1)!];
    const w = textWidth(text, 7);
    const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    labels.push(
      { type: "rect", x: mx - w / 2 - 1, y: my - 4.5, w: w + 2, h: 9, fill: "#ffffff" },
      { type: "text", x: mx - w / 2, y: my + 2.5, text, size: 7, fill: COLORS.muted },
    );
  }
  shapes.push(...labels);

  const box = (n: NetworkNode, x: number, y: number, w: number) =>
    shapes.push(...elementBox(n, x, y, w));
  columns.forEach((list, at) => {
    for (const c of list) if (c.node) box(c.node, 1 + at * step, c.y - NODE_HEIGHT / 2, nodeWidth);
  });

  let bottom = Math.max(0, ...columns.flat().map((c) => c.y + c.height / 2));
  const total = Math.max(width, count * step - COLUMN_GAP + 2);
  const breaks: number[] = [];
  if (single.length > 0) {
    if (linked.length > 0) {
      breaks.push(bottom + ROW_GAP / 2);
      shapes.push({
        type: "text",
        x: 1,
        y: bottom + 24,
        text: "Without dependencies",
        size: SIZE,
        fill: COLORS.muted,
      });
      bottom += 30;
    } else bottom = 1;
    const perRow = Math.max(1, Math.floor((total - 2 + ROW_GAP) / (MAX_WIDTH - 10 + ROW_GAP)));
    const w = (total - 2 - ROW_GAP * (perRow - 1)) / perRow;
    single.forEach((n, i) => {
      const row = Math.floor(i / perRow);
      box(n, 1 + (i % perRow) * (w + ROW_GAP), bottom + row * (NODE_HEIGHT + ROW_GAP), w);
      if (i % perRow === 0 && i > 0)
        breaks.push(bottom + row * (NODE_HEIGHT + ROW_GAP) - ROW_GAP / 2);
    });
    bottom += Math.ceil(single.length / perRow) * (NODE_HEIGHT + ROW_GAP) - ROW_GAP;
  }
  // The linked part may be split where no node is.
  const spans = columns
    .flat()
    .filter((c) => c.node)
    .map((c) => [c.y - NODE_HEIGHT / 2, c.y + NODE_HEIGHT / 2] as const)
    .sort((a, b) => a[0] - b[0]);
  let end = spans[0]?.[1] ?? 0;
  for (const [from, to] of spans) {
    if (from > end) breaks.push((from + end) / 2);
    end = Math.max(end, to);
  }
  return {
    width: total,
    height: bottom + 2,
    label,
    header: 0,
    breaks: breaks.sort((a, b) => a - b),
    shrink: true,
    shapes,
  };
}
