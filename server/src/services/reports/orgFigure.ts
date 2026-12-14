/**
 * An organization as a figure, arranged like the Organization panel (the
 * library's `org` layout): subordinates in a row below their manager, a
 * manager's subordinates without subordinates of their own in a column (or as
 * the position's `layout` says: a tree is a row, a list an indented column of
 * whole subtrees), assistants beside the line down from the position they assist. 2nd
 * reporting lines are dashed, 3rd dotted, each drawn with the organization's
 * connector (curved, straight or right angles); a legend below names them and
 * the departments.
 */
import {
  type DepartmentStyle,
  type OrgConnector,
  type OrgAnchor,
  type OrgPoint,
  ORG_BOX_SIZE,
  type Organization,
  connectorOf,
  lineLabelOf,
  type OrgLayout,
  type ReportingLevel,
  type ReportingLine,
  departmentLook,
  isListLayout,
  tintColor,
} from "@planning/shared";
import {
  COLORS,
  type Drawing,
  type JpegImage,
  type Shape,
  fitText,
  textWidth,
} from "./document.js";

export interface OrgFigureDepartment {
  name: string;
  color: string;
  style: DepartmentStyle;
}

export interface OrgFigurePosition {
  id: string;
  parentId: string | null;
  assistant: boolean;
  title: string;
  /** The holder's name; null = vacant. */
  name: string | null;
  initials: string;
  picture: { href: string; image: JpegImage } | null;
  department: OrgFigureDepartment | null;
  reportsTo: ReportingLine[];
  /** How its subordinates are drawn (missing = auto). */
  layout?: OrgLayout;
}

const W = 150;
const H = 44;
/** Between subtrees side by side. */
const HGAP = 14;
/** From a manager down to its subordinates. */
const LEVEL_GAP = 26;
/** Between assistant rows, and from the manager to the first. */
const AV = 10;
/** From the line down to an assistant. */
const AGAP = 12;
/**
 * Subordinates in a column, as ar-graph-view's (its `indent` 24, half its
 * level gap 24, scaled from the panel's boxes to these): their left side this
 * far right of the manager's, the first this far below it, and the line down
 * (the spine) half the indent in from the manager's left side.
 */
const INDENT = 17;
const COLUMN_GAP = 17;
const SPINE = INDENT / 2;
const AVATAR = 28;
const LINE = { stroke: COLORS.muted, width: 0.9 };
const LEVEL_COLORS: Record<ReportingLevel, string> = { 2: COLORS.slots[0], 3: COLORS.slots[1] };

/** A subtree's size, and how to draw it with its top left corner at a point. */
interface Block {
  w: number;
  h: number;
  /** From the block's left edge to the middle of its top box. */
  center: number;
  place(left: number, top: number): void;
}

/** `positions`: siblings in their order. */
export function orgDrawing(
  label: string,
  positions: OrgFigurePosition[],
  width: number,
  look: Pick<Organization, "connectors" | "lineLabels"> = {},
): Drawing {
  const ids = new Set(positions.map((p) => p.id));
  const children = new Map<string | null, OrgFigurePosition[]>();
  for (const p of positions) {
    const parent = p.parentId !== null && ids.has(p.parentId) ? p.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), p]);
  }
  const kidsOf = (id: string | null) => children.get(id) ?? [];

  const lines: Shape[] = [];
  const boxes: Shape[] = [];
  const levels = new Set<number>();
  const boxAt = new Map<string, { x: number; y: number }>();
  const line = (...points: [number, number][]) => lines.push({ type: "line", points, ...LINE });

  const block = (p: OrgFigurePosition): Block => {
    const kids = kidsOf(p.id);
    const assistants = kids.filter((k) => k.assistant);
    const subs = kids.filter((k) => !k.assistant).map((k) => ({ k, b: block(k) }));
    // Like the library's `org` preset: leaves under one manager in a column; or as chosen.
    const column = isListLayout(
      p.layout,
      subs.length,
      subs.some(({ k }) => kidsOf(k.id).length > 0),
    );
    const rowWidth = subs.reduce((sum, s) => sum + s.b.w, 0) + HGAP * Math.max(0, subs.length - 1);
    const leftNeed = Math.max(
      W / 2,
      assistants.length > 1 ? AGAP + W : 0,
      column ? 0 : rowWidth / 2,
    );
    const rightNeed = Math.max(
      W / 2,
      assistants.length > 0 ? AGAP + W : 0,
      column ? INDENT - W / 2 + Math.max(...subs.map((s) => s.b.w)) : rowWidth / 2,
    );
    const assistantRows = Math.ceil(assistants.length / 2);
    const assistantsEnd = H + assistantRows * (AV + H);
    const subsTop = assistantsEnd + (column ? COLUMN_GAP : LEVEL_GAP);
    const subsHeight = column
      ? subs.reduce((sum, s) => sum + s.b.h, 0) + AV * (subs.length - 1)
      : Math.max(0, ...subs.map((s) => s.b.h));
    return {
      w: leftNeed + rightNeed,
      h: subs.length > 0 ? subsTop + subsHeight : assistantsEnd,
      center: leftNeed,
      place(left, top) {
        const cx = left + leftNeed;
        drawBox(p, cx - W / 2, top);
        levels.add(top);
        if (kids.length === 0) return;
        // The line down from the manager: past its assistants to its subordinates.
        let bottom = top + assistantsEnd - H / 2;
        assistants.forEach((a, i) => {
          const y = top + H + AV + Math.floor(i / 2) * (AV + H);
          // The first on the right, the next on the left, and so on.
          const x = i % 2 === 0 ? cx + AGAP : cx - AGAP - W;
          line([cx, y + H / 2], [i % 2 === 0 ? x : x + W, y + H / 2]);
          drawBox(a, x, y);
        });
        if (column && subs.length > 0) {
          // Each subtree hangs from the spine near the manager's left side, its top box facing it.
          const spine = cx - W / 2 + SPINE;
          let spineTop = top + H;
          if (assistants.length > 0) {
            // Past the assistants down the middle, then across to the spine.
            spineTop = top + assistantsEnd + COLUMN_GAP / 2;
            line([cx, bottom], [cx, spineTop], [spine, spineTop]);
          }
          let y = top + subsTop;
          let last = spineTop;
          for (const s of subs) {
            const left = cx - W / 2 + INDENT;
            s.b.place(left, y);
            line([spine, y + H / 2], [left + s.b.center - W / 2, y + H / 2]);
            last = y + H / 2;
            y += s.b.h + AV;
          }
          line([spine, spineTop], [spine, last]);
          levels.add(top + subsTop);
        } else if (subs.length > 0) {
          const bus = top + subsTop - LEVEL_GAP / 2;
          let x = cx - rowWidth / 2;
          const drops: number[] = [];
          for (const s of subs) {
            const drop = x + s.b.center;
            s.b.place(x, top + subsTop);
            line([drop, bus], [drop, top + subsTop]);
            drops.push(drop);
            x += s.b.w + HGAP;
          }
          line([Math.min(cx, ...drops), bus], [Math.max(cx, ...drops), bus]);
          bottom = bus;
        }
        if (bottom > top + H) line([cx, top + H], [cx, bottom]);
      },
    };
  };

  const drawBox = (p: OrgFigurePosition, x: number, y: number) => {
    boxAt.set(p.id, { x, y });
    boxes.push(...positionBox(p, x, y));
  };

  // The top positions side by side.
  const roots = kidsOf(null).map(block);
  const chartWidth =
    roots.reduce((sum, b) => sum + b.w, 0) + HGAP * 2 * Math.max(0, roots.length - 1);
  const total = Math.max(width, chartWidth + 4);
  let x = (total - chartWidth) / 2;
  for (const b of roots) {
    b.place(x, 1);
    x += b.w + HGAP * 2;
  }
  let height = Math.max(0, ...roots.map((b) => b.h)) + 2;

  // 2nd and 3rd reporting lines, under the boxes.
  const secondary: Shape[] = [];
  const used = new Set<ReportingLevel>();
  for (const p of positions)
    for (const r of p.reportsTo) {
      const from = boxAt.get(p.id);
      const to = boxAt.get(r.managerId);
      if (!from || !to) continue;
      used.add(r.level);
      secondary.push({
        type: "line",
        points: connectorPoints(from, to, connectorOf(look, r.level), r),
        stroke: LEVEL_COLORS[r.level],
        width: 1.1,
        ...(r.level === 2 ? { dashed: true } : { dotted: true }),
      });
    }

  // The legend: the reporting lines and the departments shown.
  const legend: Shape[] = [];
  const departments = new Map<string, OrgFigureDepartment>();
  for (const p of positions) if (p.department) departments.set(p.department.name, p.department);
  if (used.size > 0 || departments.size > 0) {
    const y = height + 12;
    let lx = 2;
    for (const level of [2, 3] as const) {
      if (!used.has(level)) continue;
      legend.push({
        type: "line",
        points: [
          [lx, y - 2.5],
          [lx + 22, y - 2.5],
        ],
        stroke: LEVEL_COLORS[level],
        width: 1.1,
        ...(level === 2 ? { dashed: true } : { dotted: true }),
      });
      const text = lineLabelOf(look, level);
      legend.push({ type: "text", x: lx + 26, y, text, size: 7, fill: COLORS.text });
      lx += 26 + textWidth(text, 7) + 14;
    }
    for (const d of [...departments.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      const w = 10 + 4 + textWidth(d.name, 7);
      if (lx + w > total && lx > 2) break;
      legend.push(...swatch(d, lx, y - 7.5));
      legend.push({ type: "text", x: lx + 14, y, text: d.name, size: 7, fill: COLORS.text });
      lx += w + 14;
    }
    height = y + 4;
  }

  const breaks = [...levels]
    .filter((y) => y > 1)
    .map((y) => y - LEVEL_GAP / 2)
    .sort((a, b) => a - b);
  return {
    width: total,
    height,
    label,
    header: 0,
    breaks,
    shrink: true,
    shapes: [...lines, ...secondary, ...boxes, ...legend],
  };
}

/** Where the line from a box's centre towards another box's centre leaves the box. */
function edgePoint(from: { x: number; y: number }, to: { x: number; y: number }): [number, number] {
  const [cx, cy] = [from.x + W / 2, from.y + H / 2];
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  if (dx === 0 && dy === 0) return [cx, cy];
  const t = Math.min(
    dx === 0 ? Infinity : W / 2 / Math.abs(dx),
    dy === 0 ? Infinity : H / 2 / Math.abs(dy),
  );
  return [cx + dx * t, cy + dy * t];
}

type Box = { x: number; y: number };
/** How a reporting line is routed (all optional). */
export type LineRoute = Pick<ReportingLine, "fromAnchor" | "toAnchor" | "bends" | "span">;
type Point = [number, number];
/** An end of a line: the point on the box and the direction out of it. */
type End = { at: Point; out: Point };

/** The end at a stored anchor: where the ray from the centre through it leaves the box. */
function anchoredEnd(box: Box, anchor: OrgAnchor): End | null {
  const m = Math.max(Math.abs(anchor.x), Math.abs(anchor.y));
  if (m === 0) return null;
  const at: Point = [
    box.x + W / 2 + (anchor.x / m) * (W / 2),
    box.y + H / 2 + (anchor.y / m) * (H / 2),
  ];
  const out: Point =
    Math.abs(anchor.x) >= Math.abs(anchor.y) ? [Math.sign(anchor.x), 0] : [0, Math.sign(anchor.y)];
  return { at, out };
}

/**
 * The ends facing each other: top/bottom when the boxes are apart vertically,
 * else left/right.
 */
function facingEnds(from: Box, to: Box): [End, End] {
  const [ax, ay, bx, by] = [from.x + W / 2, from.y + H / 2, to.x + W / 2, to.y + H / 2];
  const vertical = Math.abs(by - ay) >= H;
  const s = Math.sign(vertical ? by - ay : bx - ax) || 1;
  return vertical
    ? [
        { at: [ax, ay + (s * H) / 2], out: [0, s] },
        { at: [bx, by - (s * H) / 2], out: [0, -s] },
      ]
    : [
        { at: [ax + (s * W) / 2, ay], out: [s, 0] },
        { at: [bx - (s * W) / 2, by], out: [-s, 0] },
      ];
}

/**
 * A reporting line from one box to another, ending at the stored anchors
 * (`fromAnchor` on the first box, `toAnchor` on the second) or else facing
 * the other box. Straight: without anchors between the box edges on the line
 * between the centres. Right angles: out of each side, through the middle
 * between them. Curved: a cubic Bézier leaving and arriving along the sides'
 * normals. With `bends` (the panel's, moved to these boxes) the line runs
 * through them as in the panel (`routeThrough`).
 */
export function connectorPoints(
  from: Box,
  to: Box,
  connector: OrgConnector,
  route: LineRoute = {},
): Point[] {
  const { fromAnchor, toAnchor, bends } = route;
  if (bends?.length) return routeThrough(from, to, connector, route);
  const facing = facingEnds(from, to);
  const a = (fromAnchor && anchoredEnd(from, fromAnchor)) || facing[0];
  const b = (toAnchor && anchoredEnd(to, toAnchor)) || facing[1];
  if (connector === "straight")
    return [fromAnchor ? a.at : edgePoint(from, to), toAnchor ? b.at : edgePoint(to, from)];
  const [dx, dy] = [b.at[0] - a.at[0], b.at[1] - a.at[1]];
  if (connector === "orthogonal") {
    const aVertical = a.out[0] === 0;
    const bVertical = b.out[0] === 0;
    if (aVertical && bVertical) {
      const my = a.at[1] + dy / 2;
      return [a.at, [a.at[0], my], [b.at[0], my], b.at];
    }
    if (!aVertical && !bVertical) {
      const mx = a.at[0] + dx / 2;
      return [a.at, [mx, a.at[1]], [mx, b.at[1]], b.at];
    }
    return [a.at, aVertical ? [a.at[0], b.at[1]] : [b.at[0], a.at[1]], b.at];
  }
  // Curved: control points out of each side, half the distance along its axis.
  const reach = (e: End) => Math.max(12, Math.abs(e.out[0] !== 0 ? dx : dy) / 2);
  const c1: Point = [a.at[0] + a.out[0] * reach(a), a.at[1] + a.out[1] * reach(a)];
  const c2: Point = [b.at[0] + b.out[0] * reach(b), b.at[1] + b.out[1] * reach(b)];
  const steps = 16;
  return Array.from({ length: steps + 1 }, (_, i): Point => {
    const t = i / steps;
    const u = 1 - t;
    const mix = (k: 0 | 1) =>
      u * u * u * a.at[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * b.at[k];
    return [mix(0), mix(1)];
  });
}

/** Clearance of a right-angled line in front of a box before it turns. */
const CLEAR = 12;

const centreOf = (box: Box): Point => [box.x + W / 2, box.y + H / 2];

/** Where the ray from a box's centre towards a point leaves the box. */
function exitToward(box: Box, p: Point): Point {
  const [cx, cy] = centreOf(box);
  const [dx, dy] = [p[0] - cx, p[1] - cy];
  if (dx === 0 && dy === 0) return [cx, cy];
  const t = Math.min(
    dx === 0 ? Infinity : W / 2 / Math.abs(dx),
    dy === 0 ? Infinity : H / 2 / Math.abs(dy),
  );
  return [cx + dx * Math.min(t, 1), cy + dy * Math.min(t, 1)];
}

/**
 * The end of a right-angled line on a box towards its first corner `first`
 * (`next` the corner after it): at the anchor, or else out of the side facing
 * the corner, in line with it where the side allows.
 */
function orthogonalEnd(box: Box, first: Point, next: Point | undefined, anchor?: OrgAnchor): End {
  const stored = anchor && anchoredEnd(box, anchor);
  if (stored) return stored;
  const [cx, cy] = centreOf(box);
  const inX = Math.abs(first[0] - cx) <= W / 2;
  const inY = Math.abs(first[1] - cy) <= H / 2;
  // Leave across the first segment: up or down to a horizontal one.
  const vertical =
    next && (Math.abs(next[0] - first[0]) > 1e-6 || Math.abs(next[1] - first[1]) > 1e-6)
      ? Math.abs(next[0] - first[0]) > Math.abs(next[1] - first[1])
      : inX || !inY;
  const s = (vertical ? Math.sign(first[1] - cy) : Math.sign(first[0] - cx)) || 1;
  const half = vertical ? W / 2 : H / 2;
  const margin = Math.min(10, half / 2);
  const along = Math.max(
    -half + margin,
    Math.min(half - margin, vertical ? first[0] - cx : first[1] - cy),
  );
  return vertical
    ? { at: [cx + along, cy + (s * H) / 2], out: [0, s] }
    : { at: [cx + (s * W) / 2, cy + along], out: [s, 0] };
}

/** From an end to a corner with right angles: one turn, or out a little first. */
function toCorner(end: End, p: Point): Point[] {
  const horizontal = end.out[0] !== 0;
  const [a, d] = [end.at, end.out];
  const ahead = horizontal ? (p[0] - a[0]) * d[0] : (p[1] - a[1]) * d[1];
  const inLine = horizontal ? Math.abs(p[1] - a[1]) < 1e-6 : Math.abs(p[0] - a[0]) < 1e-6;
  if (ahead >= CLEAR || (inLine && ahead > 0))
    return [a, horizontal ? [p[0], a[1]] : [a[0], p[1]], p];
  const o: Point = [a[0] + d[0] * CLEAR, a[1] + d[1] * CLEAR];
  return [a, o, horizontal ? [o[0], p[1]] : [p[0], o[1]], p];
}

/** A polyline without repeated points and without corners that lie in line. */
function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 1e-6 && Math.abs(last[1] - p[1]) < 1e-6) continue;
    const before = out[out.length - 2];
    if (
      before &&
      last &&
      Math.abs(
        (last[0] - before[0]) * (p[1] - last[1]) - (last[1] - before[1]) * (p[0] - last[0]),
      ) < 1e-6
    )
      out.pop();
    out.push(p);
  }
  return out;
}

/**
 * A coordinate of a bend from the panel to the figure, along one axis. `p`:
 * the panel's box centres and half box size, `f` the figure's. A bend keeps
 * its place relative to the two boxes: between their sides (in the gap
 * between them, or across a box) it is mapped linearly between the same
 * sides, beyond them it keeps its distance, scaled to the figure's boxes.
 * Without matching sides (the boxes overlap on this axis in one of the
 * two), the centres alone are used.
 */
/** An element of a list known to be there. */
const at = <T>(list: readonly T[], i: number): T => list[i] as T;

function mapAxis(
  v: number,
  p: { a: number; b: number; half: number },
  f: { a: number; b: number; half: number },
): number {
  const scale = f.half / p.half;
  const strictly = (pairs: [number, number][]) =>
    pairs.every((x, i) => i === 0 || (x[0] > at(pairs, i - 1)[0] && x[1] > at(pairs, i - 1)[1]));
  const sides: [number, number][] = (
    [
      [p.a - p.half, f.a - f.half],
      [p.a + p.half, f.a + f.half],
      [p.b - p.half, f.b - f.half],
      [p.b + p.half, f.b + f.half],
    ] as [number, number][]
  ).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const centres = (
    [
      [p.a, f.a],
      [p.b, f.b],
    ] as [number, number][]
  ).sort((x, y) => x[0] - y[0]);
  const pairs = strictly(sides)
    ? sides
    : strictly(centres)
      ? centres
      : [[p.a, f.a] as [number, number]];
  const first = at(pairs, 0);
  const last = at(pairs, pairs.length - 1);
  if (v <= first[0]) return first[1] + (v - first[0]) * scale;
  if (v >= last[0]) return last[1] + (v - last[0]) * scale;
  const i = pairs.findIndex((x) => x[0] >= v);
  const [p0, f0] = at(pairs, i - 1);
  const [p1, f1] = at(pairs, i);
  return f0 + ((v - p0) / (p1 - p0)) * (f1 - f0);
}

/**
 * A reporting line through the bends stored in the panel, as ar-graph-view
 * draws it. The bends are relative to the middle between the boxes' centres,
 * in the panel's pixels; with the boxes' `span` there they keep their place
 * relative to the boxes (`mapAxis`), else they are scaled to these boxes. Right angles: the bends
 * are the corners (a corner added where two are not in line), and each end
 * leaves its box towards the nearest one. Straight: through the bends.
 * Curved: a smooth curve through them, leaving an anchor square to its side.
 */
function routeThrough(from: Box, to: Box, connector: OrgConnector, route: LineRoute): Point[] {
  const { fromAnchor, toAnchor, span } = route;
  const bends: OrgPoint[] = route.bends ?? [];
  const [ax, ay] = centreOf(from);
  const [bx, by] = centreOf(to);
  const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
  const [sx, sy] = [W / ORG_BOX_SIZE.width, H / ORG_BOX_SIZE.height];
  const axis = (k: "x" | "y", v: number) => {
    const [fa, fb, half] = k === "x" ? [ax, bx, W / 2] : [ay, by, H / 2];
    const panelHalf = (k === "x" ? ORG_BOX_SIZE.width : ORG_BOX_SIZE.height) / 2;
    const m = k === "x" ? mx : my;
    if (!span) return m + v * (k === "x" ? sx : sy);
    return mapAxis(v, { a: -span[k] / 2, b: span[k] / 2, half: panelHalf }, { a: fa, b: fb, half });
  };
  const pts = bends.map((b): Point => [axis("x", b.x), axis("y", b.y)]);
  if (connector === "orthogonal") {
    const corners: Point[] = [at(pts, 0)];
    for (const p of pts.slice(1)) {
      const last = at(corners, corners.length - 1);
      if (Math.abs(last[0] - p[0]) > 1e-6 && Math.abs(last[1] - p[1]) > 1e-6)
        corners.push([p[0], last[1]]);
      corners.push(p);
    }
    const first = at(corners, 0);
    const last = at(corners, corners.length - 1);
    const start = toCorner(orthogonalEnd(from, first, corners[1], fromAnchor), first);
    const end = toCorner(orthogonalEnd(to, last, corners[corners.length - 2], toAnchor), last);
    return simplify([...start, ...corners.slice(1, -1), ...end.reverse()]);
  }
  const a = (fromAnchor && anchoredEnd(from, fromAnchor)) || null;
  const b = (toAnchor && anchoredEnd(to, toAnchor)) || null;
  const f: Point[] = [
    a ? a.at : exitToward(from, at(pts, 0)),
    ...pts,
    b ? b.at : exitToward(to, at(pts, pts.length - 1)),
  ];
  if (connector === "straight") return f;
  // Curved: a cubic piece between each two points, tangents as ar-graph-view's.
  const sub = (p: Point, q: Point): Point => [p[0] - q[0], p[1] - q[1]];
  const len = (v: Point) => Math.hypot(v[0], v[1]);
  const n = f.length - 1;
  const tangent = (i: number): Point => {
    if (i === 0) {
      const v = sub(at(f, 1), at(f, 0));
      return a ? [a.out[0] * len(v), a.out[1] * len(v)] : v;
    }
    if (i === n) {
      const v = sub(at(f, n), at(f, n - 1));
      return b ? [-b.out[0] * len(v), -b.out[1] * len(v)] : v;
    }
    const v = sub(at(f, i + 1), at(f, i - 1));
    return [v[0] / 2, v[1] / 2];
  };
  const steps = 8;
  const out: Point[] = [at(f, 0)];
  for (let i = 0; i < n; i++) {
    const [t0, t1] = [tangent(i), tangent(i + 1)];
    const c1: Point = [at(f, i)[0] + t0[0] / 3, at(f, i)[1] + t0[1] / 3];
    const c2: Point = [at(f, i + 1)[0] - t1[0] / 3, at(f, i + 1)[1] - t1[1] / 3];
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      const mix = (j: 0 | 1) =>
        u * u * u * at(f, i)[j] +
        3 * u * u * t * c1[j] +
        3 * u * t * t * c2[j] +
        t * t * t * at(f, i + 1)[j];
      out.push([mix(0), mix(1)]);
    }
  }
  return out;
}

function swatch(d: OrgFigureDepartment, x: number, y: number): Shape[] {
  const c = departmentLook(d);
  return [
    { type: "rect", x, y, w: 10, h: 10, radius: 2, fill: c.border },
    {
      type: "rect",
      x: x + c.borderWidth,
      y: y + c.borderWidth,
      w: 10 - 2 * c.borderWidth,
      h: 10 - 2 * c.borderWidth,
      radius: 1.5,
      fill: c.fill,
    },
  ];
}

/** A position: picture (or initials), title, holder and department. */
function positionBox(p: OrgFigurePosition, x: number, y: number): Shape[] {
  const c = departmentLook(p.department);
  const muted = c.text === "#ffffff" ? tintColor(c.fill, 0.75) : COLORS.muted;
  const ax = x + 7;
  const ay = y + (H - AVATAR) / 2;
  const tx = ax + AVATAR + 6;
  const room = x + W - 5 - tx;
  const shapes: Shape[] = [
    { type: "rect", x, y, w: W, h: H, radius: 3, fill: c.border },
    {
      type: "rect",
      x: x + c.borderWidth,
      y: y + c.borderWidth,
      w: W - 2 * c.borderWidth,
      h: H - 2 * c.borderWidth,
      radius: Math.max(0, 3 - c.borderWidth / 2),
      fill: c.fill,
    },
  ];
  if (p.picture)
    shapes.push({
      type: "image",
      x: ax,
      y: ay,
      w: AVATAR,
      h: AVATAR,
      href: p.picture.href,
      image: p.picture.image,
      round: true,
    });
  else {
    const size = 9;
    const text = p.name ? p.initials : "–";
    shapes.push(
      {
        type: "rect",
        x: ax,
        y: ay,
        w: AVATAR,
        h: AVATAR,
        radius: AVATAR / 2,
        fill: c.text === "#ffffff" ? tintColor(c.fill, 0.3) : COLORS.grid,
      },
      {
        type: "text",
        x: ax + (AVATAR - textWidth(text, size, true)) / 2,
        y: ay + AVATAR / 2 + size * 0.35,
        text,
        size,
        fill: c.text === "#ffffff" ? "#ffffff" : COLORS.muted,
        bold: true,
      },
    );
  }
  shapes.push(
    {
      type: "text",
      x: tx,
      y: y + 14,
      text: fitText(p.title, 8, room, true),
      size: 8,
      fill: c.text,
      bold: true,
    },
    {
      type: "text",
      x: tx,
      y: y + 25,
      text: fitText(p.name ?? "Vacant", 7.5, room),
      size: 7.5,
      fill: p.name ? c.text : muted,
    },
  );
  if (p.department)
    shapes.push({
      type: "text",
      x: tx,
      y: y + 35.5,
      text: fitText(p.department.name, 6.5, room),
      size: 6.5,
      fill: muted,
    });
  return shapes;
}
