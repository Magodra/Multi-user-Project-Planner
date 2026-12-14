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
  type OrgConnectors,
  connectorOf,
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
/** From the line down to an assistant, and to subordinates in a column. */
const AGAP = 12;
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
  connectors: OrgConnectors = {},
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
      column ? AGAP + Math.max(...subs.map((s) => s.b.w)) : rowWidth / 2,
    );
    const assistantRows = Math.ceil(assistants.length / 2);
    const assistantsEnd = H + assistantRows * (AV + H);
    const subsTop = assistantsEnd + LEVEL_GAP;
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
        if (column) {
          // Each subtree hangs from the line down, its top box's left side facing it.
          let y = top + subsTop;
          for (const s of subs) {
            s.b.place(cx + AGAP, y);
            line([cx, y + H / 2], [cx + AGAP + s.b.center - W / 2, y + H / 2]);
            bottom = y + H / 2;
            y += s.b.h + AV;
          }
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
        line([cx, top + H], [cx, bottom]);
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
        points: connectorPoints(
          from,
          to,
          connectorOf({ connectors }, r.level),
          r.fromAnchor,
          r.toAnchor,
        ),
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
      const text = `${level === 2 ? "2nd" : "3rd"} reporting`;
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
 * normals.
 */
export function connectorPoints(
  from: Box,
  to: Box,
  connector: OrgConnector,
  fromAnchor?: OrgAnchor,
  toAnchor?: OrgAnchor,
): Point[] {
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
