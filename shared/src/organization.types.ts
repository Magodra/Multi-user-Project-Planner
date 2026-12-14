/**
 * Project organizations: org charts of positions, each held by a project
 * member (or vacant), with a title and a department.
 *
 * - A project may have several organizations (e.g. the project team, the
 *   steering committee, the customer's organization).
 * - Primary reporting is the hierarchy (`OrgPosition.parentId`). An assistant
 *   (`assistant`) is drawn beside the line down from the position it assists
 *   and has no subordinates.
 * - Second and third reporting lines (`OrgPosition.reportsTo`) connect a
 *   position to further managers in the same organization.
 * - Departments belong to the project, are shared by its organizations and
 *   give positions their colour.
 */
import type { UUID, Versioned } from "./types.js";

export interface Organization extends Versioned {
  projectId: UUID;
  name: string;
  description: string;
  /** How the 2nd and 3rd reporting lines are drawn; missing = curved. */
  connectors?: OrgConnectors;
  /**
   * The names of the 2nd and 3rd reporting lines, e.g. "Functional", shown in
   * legends, menus and forms; missing = "2nd reporting" / "3rd reporting".
   */
  lineLabels?: OrgLineLabels;
}

/** Per reporting level: "2" and "3". */
export type OrgLineLabels = Partial<Record<`${ReportingLevel}`, string>>;

/** At most this many characters in a reporting line's name. */
export const MAX_LINE_LABEL = 60;

/** The name of an organization's 2nd or 3rd reporting lines (`reportingLevelText` by default). */
export const lineLabelOf = (
  organization: Pick<Organization, "lineLabels"> | null | undefined,
  level: ReportingLevel,
): string => organization?.lineLabels?.[`${level}`]?.trim() || reportingLevelText(level);

/** The shape of a reporting line between two positions. */
export const ORG_CONNECTORS = ["curved", "straight", "orthogonal"] as const;
export type OrgConnector = (typeof ORG_CONNECTORS)[number];
export const ORG_CONNECTOR_LABELS: Record<OrgConnector, string> = {
  curved: "Curved",
  straight: "Straight",
  orthogonal: "Right angles",
};
/** Per reporting level: "2" and "3". */
export type OrgConnectors = Partial<Record<`${ReportingLevel}`, OrgConnector>>;

export const connectorOf = (
  organization: Pick<Organization, "connectors"> | null | undefined,
  level: ReportingLevel,
): OrgConnector => organization?.connectors?.[`${level}`] ?? "curved";

/**
 * How a department colours its positions: `filled` (the colour as background,
 * white text), `light` (a tint of it, with a border in the colour) or
 * `outline` (white, with a thick border in the colour).
 */
export const DEPARTMENT_STYLES = ["filled", "light", "outline"] as const;
export type DepartmentStyle = (typeof DEPARTMENT_STYLES)[number];

export interface Department extends Versioned {
  projectId: UUID;
  name: string;
  /** "#rrggbb". */
  color: string;
  style: DepartmentStyle;
}

/** Second and third reporting lines; the first is the hierarchy. */
export const REPORTING_LEVELS = [2, 3] as const;
export type ReportingLevel = (typeof REPORTING_LEVELS)[number];

/**
 * How a position's subordinates are drawn: `tree` in a row below it, `list`
 * in an indented column; `auto` (also when missing) as the `org` layout does:
 * a row, but a column when none of them has subordinates of its own.
 */
export const ORG_LAYOUTS = ["auto", "tree", "list"] as const;
export type OrgLayout = (typeof ORG_LAYOUTS)[number];

export const ORG_LAYOUT_LABELS: Record<OrgLayout, string> = {
  auto: "Automatic",
  tree: "Tree",
  list: "List",
};

/**
 * Subordinates in a column? (`hasDeeper`: one of them has subordinates of its
 * own.) Automatically, as ar-graph-view's `org` preset (`leaves: "column"`):
 * subordinates that have none of their own, even a single one.
 */
export const isListLayout = (
  layout: OrgLayout | undefined,
  subordinates: number,
  hasDeeper: boolean,
): boolean =>
  layout === "list" ? subordinates > 0 : layout === "tree" ? false : subordinates > 0 && !hasDeeper;

export interface ReportingLine {
  /** A position in the same organization. */
  managerId: UUID;
  level: ReportingLevel;
  /** Where the line leaves this position; missing = facing the manager. */
  fromAnchor?: OrgAnchor;
  /** Where the line reaches the manager; missing = facing this position. */
  toAnchor?: OrgAnchor;
  /**
   * Points the line runs through, set by dragging its segments and bends in
   * the panel; missing = routed automatically. In chart pixels (a box is
   * `ORG_BOX_SIZE`), relative to the middle between the two boxes' centres,
   * so they move with the boxes. The corners of a right-angled line, the
   * bends of a straight one, points a curved one passes through.
   */
  bends?: OrgPoint[];
  /**
   * With `bends`: where the manager's box centre was, relative to this
   * position's, in the panel when the line was routed. The report figure,
   * whose boxes stand elsewhere, keeps each bend at the same place relative to
   * the two boxes with it.
   */
  span?: OrgPoint;
}

/** A point of a reporting line's route (see `ReportingLine.bends`). */
export interface OrgPoint {
  x: number;
  y: number;
}

/** The size of a position's box in the panel, the unit of `ReportingLine.bends`. */
export const ORG_BOX_SIZE = { width: 210, height: 64 } as const;

/** At most this many bends per reporting line. */
export const MAX_LINE_BENDS = 50;

/**
 * A point on a position's box where a line ends: -1 to 1 from the centre to
 * the box's sides (x right, y down). The line ends where the ray from the
 * centre through this point leaves the box; `{ x: 1, y: 0 }` is the middle of
 * the right side.
 */
export interface OrgAnchor {
  x: number;
  y: number;
}

export interface OrgPosition extends Versioned {
  projectId: UUID;
  organizationId: UUID;
  /** Primary reporting: the position this one reports to; null = top of the organization. */
  parentId: UUID | null;
  /** Place among the positions with the same parent (1, 2, 3…; gaps are fine). */
  sortOrder: number;
  /** The position's title, e.g. "Project manager". */
  title: string;
  departmentId: UUID | null;
  /** The project member holding the position; null = vacant. */
  userId: UUID | null;
  /** Drawn beside the line down from its parent; has no subordinates. */
  assistant: boolean;
  /** Second and third reporting lines, each to another position of the organization. */
  reportsTo: ReportingLine[];
  /** How its subordinates are drawn (missing = auto). */
  layout?: OrgLayout;
}

/** A position's level: 1 at the top of the organization. */
export function levelOf(positions: OrgPosition[], id: UUID): number {
  const byId = new Map(positions.map((p) => [p.id, p]));
  let level = 0;
  for (let p = byId.get(id); p && level <= positions.length; p = byId.get(p.parentId ?? ""))
    level++;
  return level;
}

/** The default text colour, and the frame of a position without a department. */
const TEXT = "#1d2330";
const MUTED = "#5b6475";

/** A colour mixed with white: `amount` 0 = the colour, 1 = white. */
export function tintColor(color: string, amount: number): string {
  const v = parseInt(color.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  const [r, g, b] = [mix((v >> 16) & 255), mix((v >> 8) & 255), mix(v & 255)];
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

/** White or dark text, whichever reads better on a colour. */
export function textColorOn(color: string): string {
  const v = parseInt(color.slice(1), 16);
  const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? TEXT : "#ffffff";
}

/**
 * How a position of a department looks (none: plain): its fill, its border
 * and its width, and its text colour. The same in the Organization panel and
 * in reports.
 */
export function departmentLook(d: Pick<Department, "color" | "style"> | null): {
  fill: string;
  border: string;
  borderWidth: number;
  text: string;
} {
  if (!d) return { fill: "#ffffff", border: MUTED, borderWidth: 0.8, text: TEXT };
  switch (d.style) {
    case "filled":
      return { fill: d.color, border: d.color, borderWidth: 0.8, text: textColorOn(d.color) };
    case "light":
      return { fill: tintColor(d.color, 0.85), border: d.color, borderWidth: 0.8, text: TEXT };
    case "outline":
      return { fill: "#ffffff", border: d.color, borderWidth: 2, text: TEXT };
  }
}

/** "2nd reporting", "3rd reporting". */
export const reportingLevelText = (level: ReportingLevel): string =>
  `${level === 2 ? "2nd" : "3rd"} reporting`;

/** Positions in the order of the chart: parents before children, siblings by `sortOrder`. */
export function positionsInOrder(positions: OrgPosition[]): OrgPosition[] {
  const byParent = new Map<string | null, OrgPosition[]>();
  const ids = new Set(positions.map((p) => p.id));
  for (const p of positions) {
    // A position whose parent is missing is shown at the top.
    const parent = p.parentId !== null && ids.has(p.parentId) ? p.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), p]);
  }
  for (const list of byParent.values())
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  const out: OrgPosition[] = [];
  const visit = (parentId: string | null) => {
    for (const p of byParent.get(parentId) ?? []) {
      out.push(p);
      visit(p.id);
    }
  };
  visit(null);
  return out;
}
