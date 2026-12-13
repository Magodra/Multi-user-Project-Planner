/**
 * A WBS as a figure, arranged like the WBS panel: the WBS on top, its top
 * level in a row, and what is below in indented columns. When the top level is
 * wider than the page it continues in another row, so the text stays readable.
 */
import { COLORS, type Drawing, type Shape, textWidth } from "./document.js";
import { BOX_HEIGHT, type BoxNode, elementBox } from "./elementBox.js";

export interface WBSFigureNode extends BoxNode {
  parentId: string | null;
}

/** Drawn dashed; `label` e.g. "FS+2d". */
export interface WBSFigureDependency {
  from: string;
  to: string;
  label: string;
}

const INDENT = 14;
const ROW_GAP = 12;
const PITCH = BOX_HEIGHT + ROW_GAP;
const MIN_WIDTH = 92;
const MAX_WIDTH = 150;
/** At the sides: the line down to further rows, and dependencies between rows. */
const SIDE = 14;
/** From a box down to the line its sub-elements hang from, and from there to them. */
const BUS = 12;

/** One element of the top level with everything below it. */
interface Branch {
  /** Parents before children, siblings in the given order. */
  nodes: { node: WBSFigureNode; depth: number; parent: number | null }[];
  indent: number;
}

/** `nodes`: siblings in their order. */
export function wbsDrawing(
  label: string,
  root: { code: string; title: string },
  nodes: WBSFigureNode[],
  dependencies: WBSFigureDependency[],
  width: number,
): Drawing {
  const children = new Map<string | null, WBSFigureNode[]>();
  for (const n of nodes) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]);
  const branches = (children.get(null) ?? []).map((top): Branch => {
    const list: Branch["nodes"] = [];
    const visit = (node: WBSFigureNode, depth: number, parent: number | null) => {
      const at = list.push({ node, depth, parent }) - 1;
      for (const c of children.get(node.id) ?? []) visit(c, depth + 1, at);
    };
    visit(top, 0, null);
    return { nodes: list, indent: Math.max(...list.map((x) => x.depth)) * INDENT };
  });

  // As many branches in a row as fit with the narrowest boxes; then the boxes fill the width.
  const gap = dependencies.length > 0 ? 34 : 16;
  // Dependencies pass on the right of each branch, so also of the last one.
  const rightSide = dependencies.length > 0 ? gap : SIDE;
  const room = width - SIDE - rightSide;
  const rows: Branch[][] = [];
  let used = 0;
  for (const b of branches) {
    const need = b.indent + MIN_WIDTH;
    if (rows.length > 0 && used + gap + need <= room) {
      rows.at(-1)!.push(b);
      used += gap + need;
    } else {
      rows.push([b]);
      used = need;
    }
  }
  const boxWidth = Math.max(
    MIN_WIDTH,
    Math.min(
      MAX_WIDTH,
      ...rows.map(
        (row) =>
          (room - gap * (row.length - 1) - row.reduce((sum, b) => sum + b.indent, 0)) / row.length,
      ),
    ),
  );
  const widthOf = (b: Branch) => b.indent + boxWidth;
  // A very deep WBS can be wider than the page: the PDF then scales it down.
  const total = Math.max(width, ...branches.map((b) => widthOf(b) + SIDE + rightSide));

  const lines: Shape[] = [];
  const boxes: Shape[] = [];
  const breaks: number[] = [];
  const line = (...points: [number, number][]) =>
    lines.push({ type: "line", points, stroke: COLORS.muted, width: 0.9 });

  const rootWidth = Math.min(MAX_WIDTH + 30, total - 2);
  const middle = total / 2;
  boxes.push(
    ...elementBox(
      { id: "", code: root.code, title: root.title, summary: true },
      middle - rootWidth / 2,
      1,
      rootWidth,
      true,
    ),
  );

  /** Where each element is; `gutter`: the free space to the right of its branch. */
  const places = new Map<string, { row: number; right: number; gutter: number; y: number }>();
  let bottom = 1 + BOX_HEIGHT;
  rows.forEach((row, r) => {
    const bus = bottom + BUS;
    const top = bus + BUS;
    if (r > 0) breaks.push(bottom + 3);
    const rowWidth = row.reduce((sum, b) => sum + widthOf(b), 0) + gap * (row.length - 1);
    // One row is centred below the WBS; several start at the left.
    let x = rows.length === 1 ? (total - rowWidth + SIDE - rightSide) / 2 : SIDE;
    const drops: number[] = [];
    for (const b of row) {
      const drop = x + boxWidth / 2;
      drops.push(drop);
      line([drop, bus], [drop, top]);
      b.nodes.forEach(({ node, depth, parent }, i) => {
        const left = x + depth * INDENT;
        const y = top + i * PITCH;
        if (parent !== null) {
          // From the spine below the parent's left edge.
          const spine = left - INDENT / 2;
          line(
            [spine, top + parent * PITCH + BOX_HEIGHT],
            [spine, y + BOX_HEIGHT / 2],
            [left, y + BOX_HEIGHT / 2],
          );
        }
        boxes.push(...elementBox(node, left, y, boxWidth));
        places.set(node.id, {
          row: r,
          right: left + boxWidth,
          gutter: x + widthOf(b),
          y: y + BOX_HEIGHT / 2,
        });
      });
      x += widthOf(b) + gap;
    }
    const from = r === 0 ? middle : 3;
    line([Math.min(from, ...drops), bus], [Math.max(from, ...drops), bus]);
    if (r === 0) line([middle, 1 + BOX_HEIGHT], [middle, bus]);
    const longest = Math.max(...row.map((b) => b.nodes.length));
    for (let i = 1; i < longest; i++) breaks.push(top + i * PITCH - ROW_GAP / 2);
    bottom = top + longest * PITCH - ROW_GAP;
    if (rows.length > 1) {
      // Along the left side to the next row.
      if (r === 0) line([middle, bus], [3, bus]);
      if (r < rows.length - 1) line([3, bus], [3, bottom + BUS]);
    }
  });

  const labels: Shape[] = [];
  dependencies.forEach(({ from, to, label: text }, i) => {
    const a = places.get(from);
    const b = places.get(to);
    if (!a || !b) return;
    // Beside each other in the free space, so fewer of them cover each other.
    const lane = (i % 4) * 2.5;
    const outX = a.gutter + 12 + lane;
    const inX = b.gutter + 12 + lane;
    const above = b.y - BOX_HEIGHT / 2 - 3 - (i % 3) * 2.5;
    const points: [number, number][] = [
      [a.right, a.y],
      [outX, a.y],
    ];
    if (a.row !== b.row) {
      // Past the other rows along the right side.
      const side = total - 2 - lane;
      const leave = a.y + BOX_HEIGHT / 2 + 3 + (i % 3) * 2.5;
      points.push([outX, leave], [side, leave], [side, above], [inX, above]);
    } else if (a.gutter !== b.gutter) points.push([outX, above], [inX, above]);
    points.push([inX, b.y], [b.right + 5, b.y]);
    lines.push(
      { type: "line", points, stroke: COLORS.slots[2], width: 0.9, dashed: true },
      {
        type: "polygon",
        points: [
          [b.right, b.y],
          [b.right + 6, b.y - 3],
          [b.right + 6, b.y + 3],
        ],
        fill: COLORS.slots[2],
      },
    );
    // On the last line down (or up) to the successor.
    const before = points.at(-3)!;
    const y = (before[1] + b.y) / 2;
    const w = textWidth(text, 6.5);
    labels.push(
      { type: "rect", x: inX - w / 2 - 1, y: y - 4, w: w + 2, h: 8, fill: "#ffffff" },
      { type: "text", x: inX - w / 2, y: y + 2.3, text, size: 6.5, fill: COLORS.slots[2] },
    );
  });

  return {
    width: total,
    height: bottom + (dependencies.length > 0 ? ROW_GAP : 2),
    label,
    header: 0,
    breaks,
    shrink: true,
    shapes: [...lines, ...boxes, ...labels],
  };
}
