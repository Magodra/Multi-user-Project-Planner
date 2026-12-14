/** The figures of a report: a plan as a Gantt chart, a timeline, and a number over time. */
import {
  type DependencyType,
  type Granularity,
  type ItemKind,
  type MetricPoint,
  type MetricRange,
  type Timeline,
  type WorkingCalendar,
  addCalendarUnits,
  axisTicks,
  calendarDaysBetween,
  compareIso,
  countAt,
  formatDateKey,
  isWorkingDay,
  isoWeek,
  maxIso,
  minIso,
  monthName,
  positionInRange,
  scaleTicks,
  seriesOf,
} from "@planning/shared";
import { COLORS, type Drawing, type Shape, fitText, textWidth } from "./document.js";

const SIZE = 8;

/** A colour mixed with 25% black: the done part of a bar, as the Gantt panel draws it. */
function darker(hex: string): string {
  const v = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) =>
    Math.round(((v >> shift) & 255) * 0.75)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Maps dates to x, with the labelled boundaries that fit. */
function timeAxis(start: string, end: string, left: number, right: number) {
  const x = (iso: string) => left + positionInRange(iso, start, end) * (right - left);
  const scales: { unit: Granularity; every: number; label(iso: string): string }[] = [
    { unit: "days", every: 1, label: formatDateKey },
    { unit: "weeks", every: 1, label: formatDateKey },
    { unit: "months", every: 1, label: (iso) => formatDateKey(iso).slice(0, 7) },
    { unit: "months", every: 3, label: (iso) => formatDateKey(iso).slice(0, 7) },
    { unit: "years", every: 1, label: (iso) => formatDateKey(iso).slice(0, 4) },
    { unit: "years", every: 5, label: (iso) => formatDateKey(iso).slice(0, 4) },
  ];
  const ticksOf = ({ unit, every }: (typeof scales)[number]) =>
    scaleTicks(start, end, unit).filter((iso) => {
      const [year, month] = formatDateKey(iso).split("-").map(Number) as [number, number];
      if (every === 1) return true;
      return unit === "months" ? (month - 1) % every === 0 : year % every === 0;
    });
  const days = positionInRange(addCalendarUnits(start, 1, "days"), start, end);
  for (const scale of scales) {
    // Not worth generating thousands of days to find that they do not fit.
    if (scale.unit === "days" && days * (right - left) < 30) continue;
    const ticks = ticksOf(scale);
    const room = (right - left) / Math.max(1, ticks.length - 1);
    if (room >= textWidth(scale.label(start), SIZE) + 8 || scale === scales.at(-1))
      return {
        x,
        ticks: ticks
          .map((iso) => ({ x: x(iso), label: scale.label(iso) }))
          .filter((t) => t.x >= left - 0.01 && t.x <= right + 0.01),
      };
  }
  return { x, ticks: [] };
}

/** Grid lines, and the labels that fit before the right edge. */
function drawAxis(
  shapes: Shape[],
  ticks: { x: number; label: string }[],
  labelY: number,
  top: number,
  bottom: number,
  right: number,
): void {
  for (const t of ticks) {
    shapes.push({
      type: "line",
      points: [
        [t.x, top],
        [t.x, bottom],
      ],
      stroke: COLORS.grid,
      width: 0.6,
    });
    if (t.x + 2 + textWidth(t.label, SIZE) <= right)
      shapes.push({
        type: "text",
        x: t.x + 2,
        y: labelY,
        text: t.label,
        size: SIZE,
        fill: COLORS.muted,
      });
  }
}

const diamond = (x: number, y: number, r: number, fill: string): Shape => ({
  type: "polygon",
  points: [
    [x, y - r],
    [x + r, y],
    [x, y + r],
    [x - r, y],
  ],
  fill,
});

export interface GanttRow {
  /** The task's id; links refer to it. */
  id: string;
  number: string;
  name: string;
  depth: number;
  kind: ItemKind;
  start: string;
  end: string;
  duration: string;
  predecessors: string;
  /** `external`: owned by this plan and shared; `reference`: owned by another plan. */
  use: "internal" | "external" | "reference";
  state: "pending" | "rejected" | null;
  /** Percent done: the bar's left part is drawn darker. */
  progress: number;
  /** Dates proposed for it in open requests. */
  proposals: { start: string; end: string }[];
  /** Its dates in each compared baseline. */
  baselines: ({ start: string; end: string } | null)[];
}

export interface GanttLink {
  from: string;
  to: string;
  type: DependencyType;
  /** The successor starts or finishes too early: red. */
  violated: boolean;
}

export interface GanttChart {
  label: string;
  rows: GanttRow[];
  links: GanttLink[];
  baselineNames: string[];
  /** Null = as far as the tasks go. */
  range: { start: string | null; end: string | null };
  /** Its non-working days are shaded, where the columns are days or hours. */
  calendar: WorkingCalendar;
  /** For the today line, if it is in the range. */
  now: string;
}

interface ScaleRow {
  unit: Granularity;
  every?: number;
  /** The first label that fits is used. */
  labels(iso: string): string[];
}

const year = (iso: string) => formatDateKey(iso).slice(0, 4);
const dayOf = (iso: string) => formatDateKey(iso).slice(8);
const shortMonth = (iso: string) => monthName(iso).slice(0, 3);
const monthIndex = (iso: string) => Number(formatDateKey(iso).slice(5, 7)) - 1;

const YEARS: ScaleRow = { unit: "years", labels: (iso) => [year(iso)] };
const MONTHS_OF_YEAR: ScaleRow = {
  unit: "months",
  labels: (iso) => [`${monthName(iso)} ${year(iso)}`, `${shortMonth(iso)} ${year(iso)}`],
};

/** The scales of the Gantt panel, finest first: two rows, and how narrow the lower one's columns may be. */
const GANTT_SCALES: { upper: ScaleRow | null; lower: ScaleRow; days: number; min: number }[] = [
  {
    upper: {
      unit: "days",
      labels: (iso) => [`${dayOf(iso)} ${shortMonth(iso)} ${year(iso)}`, dayOf(iso)],
    },
    lower: { unit: "hours", labels: (iso) => [iso.slice(11, 13)] },
    days: 1 / 24,
    min: 12,
  },
  {
    upper: MONTHS_OF_YEAR,
    lower: { unit: "days", labels: (iso) => [dayOf(iso)] },
    days: 1,
    min: 12,
  },
  {
    upper: MONTHS_OF_YEAR,
    lower: { unit: "weeks", labels: (iso) => [`W${isoWeek(iso)}`] },
    days: 7,
    min: 21,
  },
  {
    upper: YEARS,
    lower: { unit: "months", labels: (iso) => [shortMonth(iso)] },
    days: 30.44,
    min: 21,
  },
  {
    upper: YEARS,
    lower: { unit: "months", every: 3, labels: (iso) => [`Q${monthIndex(iso) / 3 + 1}`] },
    days: 91.31,
    min: 16,
  },
  { upper: null, lower: YEARS, days: 365.25, min: 24 },
  {
    upper: null,
    lower: { ...YEARS, every: 10 },
    days: 3652.5,
    min: 0,
  },
];

const HEADER_ROW = 14;
/** How far a link goes out of its tasks before it turns. */
const STUB = 8;

const outline = (
  x: number,
  y: number,
  w: number,
  h: number,
  stroke: string,
  width: number,
  dashed: boolean,
): Shape => ({
  type: "line",
  points: [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ],
  stroke,
  width,
  dashed,
});

/**
 * A plan as its Gantt panel shows it: the task columns, a calendar in two
 * rows, bars with names, dependencies, compared baselines as thin bars below
 * the tasks, proposed dates and today.
 */
export function ganttDrawing(chart: GanttChart, width: number): Drawing {
  const { label, rows, links, baselineNames, range } = chart;
  const right = width - 0.5;
  // The columns before the bars: the name gives way on a narrow page.
  const left = clamp(width * 0.44, 280, 360);
  const predecessorsX = left - 62;
  const progressX = predecessorsX - 38;
  const durationX = progressX - 50;
  const startX = durationX - 52;
  const nameX = 26;

  const dates = rows.flatMap((r) => [r, ...r.proposals, ...r.baselines.filter((b) => b !== null)]);
  const first = range.start ?? minIso(dates.map((d) => d.start))!;
  const last = range.end
    ? addCalendarUnits(range.end, 1, "days")
    : maxIso(dates.map((d) => d.end))!;
  // At least a day wide, also for a single milestone; room around what the plan has.
  const days = Math.max(1, calendarDaysBetween(first, last));
  const room = Math.ceil(days * 0.04);
  const from = range.start ? first : addCalendarUnits(first, -room, "days");
  const to = addCalendarUnits(first, range.end ? days : Math.ceil(days) + room, "days");
  const atDate = (iso: string) => left + positionInRange(iso, from, to) * (right - left);
  const perDay = (right - left) / calendarDaysBetween(from, to);
  const scale = GANTT_SCALES.find((s) => perDay * s.days >= s.min)!;

  const legend = baselineNames.length > 0 ? 14 : 0;
  const header = legend + HEADER_ROW * (scale.upper ? 2 : 1);
  const slotHeight = 2.8;
  const rowHeight = 20 + (baselineNames.length > 0 ? baselineNames.length * slotHeight + 1 : 0);
  const height = header + rows.length * rowHeight + 1;
  const BAR = { top: 4, height: 12 };
  const slotColor = (i: number) => COLORS.slots[i % COLORS.slots.length]!;

  const line = (
    points: [number, number][],
    stroke: string = COLORS.grid,
    lineWidth = 0.6,
  ): Shape => ({ type: "line", points, stroke, width: lineWidth });
  const text = (x: number, y: number, value: string, fill: string, bold = false): Shape => ({
    type: "text",
    x,
    y,
    text: value,
    size: SIZE,
    fill,
    ...(bold ? { bold } : {}),
  });

  // The chart is drawn first: the columns then cover what goes out of it to the left.
  const shapes: Shape[] = [];
  const headings: Shape[] = [];
  const scaleRow = ({ unit, every = 1, labels }: ScaleRow, top: number, gridLines: boolean) => {
    const starts = scaleTicks(from, to, unit, 5000).filter((iso) =>
      unit === "months"
        ? monthIndex(iso) % every === 0
        : Number(year(iso)) % every === 0 || every === 1,
    );
    // Years and quarters may have begun before the first tick.
    if (every > 1 && (starts.length === 0 || compareIso(starts[0]!, from) > 0))
      starts.unshift(from);
    starts.forEach((iso, i) => {
      const x = Math.max(left, atDate(iso));
      const next = i + 1 < starts.length ? Math.min(right, atDate(starts[i + 1]!)) : right;
      if (next <= x) return;
      if (x > left)
        headings.push(
          line([
            [x, top],
            [x, top + HEADER_ROW],
          ]),
        );
      if (x > left && gridLines)
        shapes.push(
          line([
            [x, header],
            [x, height - 1],
          ]),
        );
      const fits = labels(iso).find((l) => textWidth(l, SIZE) <= next - x - 2);
      if (fits)
        headings.push(text((x + next - textWidth(fits, SIZE)) / 2, top + 10, fits, COLORS.muted));
    });
  };
  if (scale.days <= 1)
    for (const day of scaleTicks(from, to, "days", 5000)) {
      if (isWorkingDay(new Date(day), chart.calendar)) continue;
      const x = Math.max(left, atDate(day));
      const x2 = Math.min(right, atDate(addCalendarUnits(day, 1, "days")));
      if (x2 > x)
        shapes.push({
          type: "rect",
          x,
          y: header,
          w: x2 - x,
          h: height - 1 - header,
          fill: COLORS.gantt.nonWorking,
        });
    }
  if (scale.upper) scaleRow(scale.upper, legend, false);
  scaleRow(scale.lower, header - HEADER_ROW, true);

  const rowTop = (i: number) => header + i * rowHeight;
  rows.forEach((_, i) =>
    shapes.push(
      line([
        [left, rowTop(i + 1)],
        [right, rowTop(i + 1)],
      ]),
    ),
  );

  /** The ends of a task's bar, where its links start and end. */
  const ends = (r: GanttRow): [number, number] =>
    r.kind === "milestone"
      ? [atDate(r.start) - 7, atDate(r.start) + 7]
      : [atDate(r.start), Math.max(atDate(r.start) + 1, atDate(r.end))];
  const indexOf = new Map(rows.map((r, i) => [r.id, i]));
  for (const link of links) {
    const a = indexOf.get(link.from);
    const b = indexOf.get(link.to);
    if (a === undefined || b === undefined) continue;
    const color = link.violated ? COLORS.late : COLORS.gantt.link;
    const middle = (i: number) => rowTop(i) + BAR.top + BAR.height / 2;
    // Out of the predecessor's start (S) or finish (F), into the successor's.
    const out = link.type[0] === "F" ? 1 : -1;
    const side = link.type[1] === "S" ? -1 : 1;
    const x1 = ends(rows[a]!)[out === 1 ? 1 : 0];
    const x2 = ends(rows[b]!)[side === 1 ? 1 : 0];
    const turn1 = x1 + out * STUB;
    const turn2 = x2 + side * STUB;
    const y1 = middle(a);
    const y2 = middle(b);
    let path: [number, number][];
    if (out === side || (turn2 - turn1) * out >= 0) {
      // One vertical line; leaving and arriving on the same side, outside both.
      const x = out !== side ? turn1 : out === 1 ? Math.max(turn1, turn2) : Math.min(turn1, turn2);
      path = [
        [x, y1],
        [x, y2],
      ];
    } else {
      // Back between the rows, on the predecessor's edge towards the successor.
      const between = b > a ? rowTop(a + 1) : rowTop(a);
      path = [
        [turn1, y1],
        [turn1, between],
        [turn2, between],
        [turn2, y2],
      ];
    }
    shapes.push(line([[x1, y1], ...path, [x2 + side * 4, y2]], color, 1));
    shapes.push({
      type: "polygon",
      points: [
        [x2, y2],
        [x2 + side * 5, y2 - 3],
        [x2 + side * 5, y2 + 3],
      ],
      fill: color,
    });
  }

  rows.forEach((r, i) => {
    const top = rowTop(i) + BAR.top;
    const bar = (start: string, end: string): [number, number] | null => {
      const x = atDate(start);
      const x2 = Math.max(x + 1, atDate(end));
      return x2 < left || x > right ? null : [x, x2];
    };
    const own = bar(r.start, r.end);
    const ring = r.state === "rejected" ? COLORS.late : r.state ? COLORS.pending : null;
    if (r.kind === "milestone") {
      const x = atDate(r.start);
      const fill = r.use === "reference" ? COLORS.gantt.reference : COLORS.gantt.milestone;
      if (x >= left && x <= right) {
        if (ring) shapes.push(diamond(x, top + BAR.height / 2, 8, ring));
        shapes.push(diamond(x, top + BAR.height / 2, 6.5, fill));
      }
    } else if (own) {
      const [x, x2] = own;
      const fill =
        r.use === "reference"
          ? COLORS.gantt.reference
          : r.kind === "activity"
            ? COLORS.gantt.activity
            : COLORS.gantt.task;
      shapes.push({
        type: "rect",
        x,
        y: top,
        w: x2 - x,
        h: BAR.height,
        fill,
        radius: 2,
      });
      if (r.progress > 0)
        shapes.push({
          type: "rect",
          x,
          y: top,
          w: ((x2 - x) * Math.min(r.progress, 100)) / 100,
          h: BAR.height,
          fill: darker(fill),
          radius: 2,
        });
      if (r.use === "external")
        shapes.push(outline(x, top, x2 - x, BAR.height, COLORS.text, 0.8, true));
      if (ring) shapes.push(outline(x - 1, top - 1, x2 - x + 2, BAR.height + 2, ring, 1.2, false));
      // The name in the part of the bar that is shown.
      const shown = [Math.max(x, left), Math.min(x2, right)] as const;
      const name = fitText(r.name, SIZE, shown[1] - shown[0] - 4);
      if (name)
        shapes.push(
          text((shown[0] + shown[1] - textWidth(name, SIZE)) / 2, top + 9, name, "#ffffff"),
        );
    }
    r.baselines.forEach((b, slot) => {
      const at = b && bar(b.start, b.end);
      if (!at) return;
      const milestone = b.start === b.end;
      shapes.push({
        type: "rect",
        x: milestone ? at[0] - 1.5 : at[0],
        y: top + BAR.height + 1 + slot * slotHeight,
        w: milestone ? 3 : at[1] - at[0],
        h: 1.9,
        fill: slotColor(slot),
        radius: 0.9,
      });
    });
    for (const p of r.proposals) {
      const at = bar(p.start, p.end);
      if (!at) continue;
      const half = p.start === p.end ? 7 : 1.5;
      shapes.push(
        outline(
          at[0] - half,
          top - 1.5,
          (p.start === p.end ? 0 : at[1] - at[0]) + 2 * half,
          BAR.height + 3,
          COLORS.pending,
          1,
          true,
        ),
      );
    }
  });

  const today = atDate(chart.now);
  if (today >= left && today <= right)
    shapes.push(
      line(
        [
          [today, header],
          [today, height - 1],
        ],
        COLORS.late,
        1,
      ),
    );

  // The columns.
  shapes.push({ type: "rect", x: 0, y: 0, w: left, h: height, fill: "#ffffff" });
  shapes.push(...headings);
  let lx = left;
  baselineNames.forEach((name, i) => {
    const shown = fitText(name, SIZE, 120);
    shapes.push({ type: "rect", x: lx, y: 5, w: 14, h: 2.5, fill: slotColor(i) });
    shapes.push(text(lx + 18, 9, shown, COLORS.muted));
    lx += 30 + textWidth(shown, SIZE);
  });
  for (const [x, title] of [
    [4, "ID"],
    [nameX, "Task"],
    [startX, "Start"],
    [durationX, "Duration"],
    [progressX, "Progress"],
    [predecessorsX, "Predecessors"],
  ] as const)
    shapes.push(text(x, header - 5, title, COLORS.muted));
  if (scale.upper)
    shapes.push(
      line([
        [left, header - HEADER_ROW],
        [right, header - HEADER_ROW],
      ]),
    );
  shapes.push(
    line(
      [
        [0, header],
        [right, header],
      ],
      COLORS.border,
    ),
    line(
      [
        [left, legend],
        [left, height - 1],
      ],
      COLORS.border,
    ),
  );

  rows.forEach((r, i) => {
    const y = rowTop(i);
    const bold = r.kind === "activity";
    const add = (x: number, value: string, space: number) =>
      shapes.push(text(x, y + 13, fitText(value, SIZE, space, bold), COLORS.text, bold));
    const indent = nameX + Math.min(r.depth, 8) * 9;
    add(4, r.number, nameX - 6);
    if (bold)
      shapes.push({
        type: "polygon",
        points: [
          [indent, y + 8.5],
          [indent + 5, y + 8.5],
          [indent + 2.5, y + 12],
        ],
        fill: COLORS.gantt.link,
      });
    add(indent + 8, r.name, startX - 14 - indent);
    add(startX, formatDateKey(r.start), 50);
    if (r.kind === "milestone") shapes.push(diamond(durationX + 10, y + 10, 3.5, COLORS.text));
    else add(durationX, r.duration, 48);
    add(progressX, `${Math.round(r.progress)}%`, 34);
    add(predecessorsX, r.predecessors, left - predecessorsX - 4);
    shapes.push(
      line([
        [0, y + rowHeight],
        [left, y + rowHeight],
      ]),
    );
  });
  return { width, height, label, header, breaks: rows.map((_, i) => rowTop(i)), shapes };
}

export interface TimelineFigureItem {
  rowId: string;
  placement: "above" | "on" | "below";
  line: number;
  name: string;
  start: string;
  end: string;
  /** The last day shown for it (inclusive). */
  finish: string;
}

/** A timeline's rows: bars in their lines, with callouts above and below them. */
export function timelineDrawing(t: Timeline, items: TimelineFigureItem[], width: number): Drawing {
  const shapes: Shape[] = [];
  const left = 110;
  const right = width - 8;
  const axis = timeAxis(t.start, t.end, left, right);
  const header = 16;
  const LINE = 16;
  const LEVEL = 12;
  /** Between the bars and the nearest callouts. */
  const GAP = 5;
  const breaks: number[] = [];
  const rowShapes: Shape[] = [];
  let y = header;

  for (const row of t.rows) {
    breaks.push(y);
    const own = items
      .filter(
        (i) =>
          i.rowId === row.id && compareIso(i.end, t.start) >= 0 && compareIso(i.start, t.end) <= 0,
      )
      .sort((a, b) => compareIso(a.start, b.start) || a.name.localeCompare(b.name));
    const isMilestone = (i: TimelineFigureItem) => i.start === i.end;
    // Callouts: each on the level nearest the bars where it does not cover another.
    // From the right, so a label is never in the way of another one's leader.
    const callouts = (placement: "above" | "below") => {
      const starts: number[] = [];
      return own
        .filter((i) => i.placement === placement)
        .reverse()
        .map((i) => {
          const dates = isMilestone(i)
            ? formatDateKey(i.start)
            : `${formatDateKey(i.start)} – ${formatDateKey(i.finish)}`;
          const text = fitText(`${i.name} (${dates})`, SIZE, 260);
          const textW = textWidth(text, SIZE);
          const at = clamp((axis.x(i.start) + axis.x(i.end)) / 2, left, right);
          const x = Math.min(at, right - textW);
          let level = starts.findIndex((start) => x + textW + 8 <= start);
          if (level < 0) level = starts.length;
          starts[level] = x;
          return { text, width: textW, at, x, level };
        });
    };
    const above = callouts("above");
    const below = callouts("below");
    const calloutSpace = (list: { level: number }[]) =>
      list.length > 0 ? Math.max(...list.map((c) => c.level + 1)) * LEVEL + GAP : 0;
    const bars = own.filter((i) => i.placement === "on");
    const lines = Math.max(1, ...bars.map((i) => i.line + 1));
    const barsTop = y + 5 + calloutSpace(above);
    const barsBottom = barsTop + lines * LINE;
    const bottom = barsBottom + calloutSpace(below) + 5;

    rowShapes.push({
      type: "rect",
      x: left,
      y: barsTop,
      w: right - left,
      h: barsBottom - barsTop,
      fill: COLORS.band,
    });
    rowShapes.push({
      type: "text",
      x: 4,
      y: barsTop + 11,
      text: fitText(row.name, 9, left - 10, true),
      size: 9,
      fill: COLORS.text,
      bold: true,
    });
    drawAxis(
      rowShapes,
      axis.ticks.map((tick) => ({ ...tick, label: "" })),
      0,
      y,
      bottom,
      right,
    );
    // Leaders first, so labels on nearer levels stay readable over them.
    const textY = (c: { level: number }, side: "above" | "below") =>
      side === "above"
        ? barsTop - GAP - 2 - c.level * LEVEL
        : barsBottom + GAP + 8 + c.level * LEVEL;
    for (const [list, side] of [
      [above, "above"],
      [below, "below"],
    ] as const) {
      for (const c of list)
        rowShapes.push({
          type: "line",
          points: [
            [c.at, side === "above" ? textY(c, side) : barsBottom],
            [c.at, side === "above" ? barsTop : textY(c, side)],
          ],
          stroke: COLORS.muted,
          width: 0.6,
        });
      for (const c of list) {
        rowShapes.push({
          type: "rect",
          x: c.x - 1,
          y: textY(c, side) - 8,
          w: c.width + 2,
          h: 10,
          fill: "#ffffff",
        });
        rowShapes.push({
          type: "text",
          x: c.x,
          y: textY(c, side),
          text: c.text,
          size: SIZE,
          fill: COLORS.text,
        });
      }
    }
    for (const i of bars) {
      const top = barsTop + i.line * LINE;
      const from = clamp(axis.x(i.start), left, right);
      const to = isMilestone(i) ? from + 5 : clamp(axis.x(i.end), from + 1, right);
      if (isMilestone(i)) rowShapes.push(diamond(from, top + 8, 5, COLORS.slots[2]));
      else
        rowShapes.push({
          type: "rect",
          x: from,
          y: top + 2,
          w: to - from,
          h: 12,
          fill: COLORS.primary,
        });
      // The name goes on the bar, or after it when there is more room there.
      const next = Math.min(
        right,
        ...bars
          .filter((b) => b.line === i.line && b !== i)
          .map((b) => axis.x(b.start))
          .filter((x) => x >= to),
      );
      const inside = isMilestone(i) ? 0 : to - from - 6;
      const onBar = textWidth(i.name, SIZE) <= inside || inside >= next - to - 8;
      const text = fitText(i.name, SIZE, onBar ? inside : next - to - 8);
      if (text)
        rowShapes.push({
          type: "text",
          x: onBar ? from + 3 : to + 3,
          y: top + 11,
          text,
          size: SIZE,
          fill: onBar ? "#ffffff" : COLORS.text,
        });
    }
    y = bottom;
    rowShapes.push({
      type: "line",
      points: [
        [0, y],
        [width, y],
      ],
      stroke: COLORS.border,
      width: 0.6,
    });
  }
  drawAxis(shapes, axis.ticks, 11, 2, header, right);
  return {
    width,
    height: y + 1,
    label: `Timeline ${t.name}`,
    header,
    breaks,
    shapes: [...shapes, ...rowShapes],
  };
}

/**
 * A number over time as a step line, as in the Project panel's metric widgets.
 * `part`: some of them (e.g. the completed ones) as a green line, with a legend.
 */
export function sizeDrawing(
  label: string,
  history: MetricPoint[],
  range: MetricRange,
  today: string,
  width: number,
  part?: { history: MetricPoint[]; unit: string; label: string },
): Drawing {
  const height = part ? 186 : 170;
  const left = 40;
  const right = width - 40;
  const top = 12;
  const bottom = height - (part ? 34 : 18);
  const series = seriesOf(history, range, today);
  const partSeries = part ? seriesOf(part.history, range, today, series.start) : null;
  const ticks = axisTicks(
    Math.max(...[series, partSeries].flatMap((s) => s?.steps.map((p) => p.count) ?? [])),
  );
  const x = (day: number) => left + (day / series.days) * (right - left);
  const y = (count: number) => bottom - (count / ticks.at(-1)!) * (bottom - top);
  const stepLine = (s: typeof series): [number, number][] => {
    const points: [number, number][] = [];
    s.steps.forEach((p, i) => {
      if (i > 0) points.push([x(p.day), y(s.steps[i - 1]!.count)]);
      points.push([x(p.day), y(p.count)]);
    });
    points.push([right, y(countAt(s, s.days))]);
    return points;
  };
  const line = stepLine(series);
  const current = countAt(series, series.days);
  const partNow = partSeries ? countAt(partSeries, partSeries.days) : 0;
  const text = (tx: number, ty: number, value: string, anchor?: "end"): Shape => ({
    type: "text",
    x: tx,
    y: ty,
    text: value,
    size: SIZE,
    fill: COLORS.muted,
    ...(anchor ? { anchor } : {}),
  });
  return {
    width,
    height,
    label: `${label}: ${current} on ${today}${part ? ` (${partNow} ${part.label})` : ""}`,
    header: 0,
    breaks: [],
    shapes: [
      {
        type: "polygon",
        points: [...line, [right, bottom], [left, bottom]],
        fill: COLORS.primaryTint,
      },
      ...ticks.flatMap((t): Shape[] => [
        {
          type: "line",
          points: [
            [left, y(t)],
            [right, y(t)],
          ],
          stroke: COLORS.grid,
          width: 0.6,
        },
        text(left - 6, y(t) + 3, String(t), "end"),
      ]),
      { type: "line", points: line, stroke: COLORS.primary, width: 1.6 },
      ...(partSeries && part
        ? ([
            { type: "line", points: stepLine(partSeries), stroke: COLORS.part, width: 1.6 },
            {
              type: "text",
              x: right + 6,
              y: y(partNow) + 3,
              text: String(partNow),
              size: 9,
              fill: COLORS.part,
              bold: true,
            },
            // Legend below the dates.
            ...legendKey(left, height - 6, COLORS.primary, part.unit),
            ...legendKey(
              left + 22 + textWidth(part.unit, SIZE) + 16,
              height - 6,
              COLORS.part,
              part.label,
            ),
          ] satisfies Shape[])
        : []),
      text(left, bottom + 13, series.start),
      text(right, bottom + 13, today, "end"),
      {
        type: "text",
        x: right + 6,
        y: y(current) + 3,
        text: String(current),
        size: 9,
        fill: COLORS.text,
        bold: true,
      },
    ],
  };
}

/** A line and its text, for a graph's legend; `y` is the text's baseline. */
function legendKey(x: number, y: number, color: string, label: string): Shape[] {
  return [
    {
      type: "line",
      points: [
        [x, y - 3],
        [x + 16, y - 3],
      ],
      stroke: color,
      width: 1.6,
    },
    { type: "text", x: x + 22, y, text: label, size: SIZE, fill: COLORS.muted },
  ];
}
