/**
 * An organization as ar-graph-view data (the library's `org` layout), plus
 * the order rules the Organization panel needs. Library-neutral apart from
 * the graph data format; no I/O.
 */
import type { Anchor, EdgeData, GraphData, NodeData } from "ar-graph-view";
import {
  type Department,
  type Organization,
  type OrgPosition,
  type PublicUser,
  type ReportingLevel,
  type ReportingLine,
  MAX_LINE_BENDS,
  ORG_BOX_SIZE,
  connectorOf,
  departmentLook,
  isListLayout,
  lineLabelOf,
} from "@planning/shared";
import { initials } from "../../components/userPicture";

/** The link layers of 2nd and 3rd reporting lines. */
export const LINE_LAYERS: Record<ReportingLevel, string> = { 2: "reporting2", 3: "reporting3" };

export const levelOfLayer = (layer: string | undefined): ReportingLevel | null =>
  layer === LINE_LAYERS[2] ? 2 : layer === LINE_LAYERS[3] ? 3 : null;

/** The edge of a reporting line: from the position to its 2nd or 3rd manager. */
export const lineId = (positionId: string, managerId: string, level: ReportingLevel) =>
  `${positionId}|${level}|${managerId}`;

export function parseLineId(
  id: string,
): { positionId: string; managerId: string; level: ReportingLevel } | null {
  const [positionId, level, managerId] = id.split("|");
  if (!positionId || !managerId || (level !== "2" && level !== "3")) return null;
  return { positionId, managerId, level: level === "2" ? 2 : 3 };
}

/** The route fields of a drawn edge, as `edge_updated` reports them. */
export type EdgeRoute = Pick<EdgeData, "source_anchor" | "target_anchor" | "bends">;

/**
 * A reporting line with the route the graph reports: its ends (missing:
 * facing the other box) and bends (none: routed automatically), rounded so
 * that a stored line compares equal. `null` resets the route. `span`: where
 * the manager's box centre is relative to the position's, kept with bends.
 */
export function withRoute(
  line: ReportingLine,
  route: EdgeRoute | null,
  span?: { x: number; y: number } | null,
): ReportingLine {
  const round = (a: Anchor) => ({
    x: Math.round(a.x * 1000) / 1000,
    y: Math.round(a.y * 1000) / 1000,
  });
  const px = (p: { x: number; y: number }) => ({
    x: Math.round(p.x * 10) / 10,
    y: Math.round(p.y * 10) / 10,
  });
  const { fromAnchor: _from, toAnchor: _to, bends: _bends, span: _span, ...rest } = line;
  const from = route?.source_anchor;
  const to = route?.target_anchor;
  const bends = route?.bends?.slice(0, MAX_LINE_BENDS);
  return {
    ...rest,
    ...(from && { fromAnchor: round(from) }),
    ...(to && { toAnchor: round(to) }),
    ...(bends?.length && { bends: bends.map(px), ...(span && { span: px(span) }) }),
  };
}

/** Whether a reporting line has a route of its own (moved ends or bends). */
export const hasRoute = (line: ReportingLine | undefined): boolean =>
  !!(line?.fromAnchor || line?.toAnchor || line?.bends?.length);

/**
 * A position's body: picture (or initials), title, holder and department,
 * and the ⋯ button that opens the panel's menu. Values are HTML-escaped by
 * the library. A button is a control to the library, so pressing it neither
 * drags nor selects the node.
 */
export const POSITION_TEMPLATE =
  '<div class="pp-org-node">' +
  '{{#picture}}<img class="pp-org-avatar" src="{{picture}}" alt="">{{/picture}}' +
  '{{#initials}}<span class="pp-org-avatar pp-org-initials">{{initials}}</span>{{/initials}}' +
  '<div class="pp-org-text"><div class="pp-org-title">{{text}}</div>' +
  '<div class="pp-org-name{{#vacant}} pp-org-vacant{{/vacant}}">{{name}}</div>' +
  '{{#department}}<div class="pp-org-department">{{department}}</div>{{/department}}</div>' +
  '<button type="button" class="pp-wbs-node-menu" aria-label="Menu: {{text}}" title="Menu">⋯</button>' +
  "</div>";

/** Every position has the same size (named node style). */
export const POSITION_STYLE = "pp_position";
const POSITION_SIZE = { ...ORG_BOX_SIZE };

const LINE_COLORS: Record<ReportingLevel, string> = { 2: "#7c3aed", 3: "#0891b2" };

/** Only pictures stored as data URLs are shown (as the user's avatar does). */
const pictureOf = (user: PublicUser | undefined) =>
  user?.picture?.startsWith("data:image/") ? user.picture : null;

/**
 * The organization as an org chart: positions under the position they report
 * to, assistants beside the line down, and 2nd and 3rd reporting lines as
 * link layers that can be hidden, drawn with the organization's
 * `connectors`, named by its `lineLabels`, and ending where their stored anchors say. `editable`:
 * positions can be dragged onto each other, and line ends moved.
 */
export function orgGraphData(
  positions: OrgPosition[],
  departments: Department[],
  users: PublicUser[],
  showLines = true,
  editable = true,
  look: Pick<Organization, "connectors" | "lineLabels"> = {},
): GraphData {
  const ids = new Set(positions.map((p) => p.id));
  const nodes: NodeData[] = positions.map((p) => {
    const arrange = arrangementOf(positions, p);
    const user = p.userId ? users.find((u) => u.id === p.userId) : undefined;
    const name = p.userId ? (user?.displayName ?? "Unknown user") : null;
    const department = departments.find((d) => d.id === p.departmentId) ?? null;
    const look = departmentLook(department);
    const picture = pictureOf(user);
    return {
      id: p.id,
      ...(p.parentId && ids.has(p.parentId) && { parent: p.parentId }),
      ...(p.assistant && { assistant: true }),
      ...(arrange && { arrange }),
      text: p.title,
      name: name ?? "Vacant",
      vacant: name === null,
      picture,
      initials: picture ? "" : name ? initials(name) : "–",
      department: department?.name ?? "",
      style: [
        POSITION_STYLE,
        {
          fill: look.fill,
          stroke: look.border,
          stroke_width: look.borderWidth * 1.5,
          color: look.text,
        },
      ],
      tooltip: [p.title, name ?? "Vacant", department?.name, p.assistant ? "Assistant" : null]
        .filter(Boolean)
        .join("\n"),
    };
  });
  const edges: EdgeData[] = positions.flatMap((p) =>
    p.reportsTo
      .filter((l) => ids.has(l.managerId))
      .map((l) => ({
        id: lineId(p.id, l.managerId, l.level),
        from: p.id,
        to: l.managerId,
        layer: LINE_LAYERS[l.level],
        ...(l.fromAnchor && { source_anchor: l.fromAnchor }),
        ...(l.toAnchor && { target_anchor: l.toAnchor }),
        ...(l.bends?.length && { bends: l.bends }),
        tooltip: `${lineLabelOf(look, l.level)}: ${p.title} → ${positions.find((m) => m.id === l.managerId)?.title ?? ""}`,
      })),
  );
  const layer = (level: ReportingLevel) => ({
    text: lineLabelOf(look, level),
    visible: showLines,
    layouts: ["hierarchy" as const],
    style: {
      dash: level === 2 ? "dashed" : "dotted",
      stroke: LINE_COLORS[level],
      stroke_width: 1.6,
      routing: connectorOf(look, level),
      target_arrow: "none",
      class: `pp-org-line pp-org-line-${level}`,
    },
  });
  return {
    link_layers: { [LINE_LAYERS[2]]: layer(2), [LINE_LAYERS[3]]: layer(3) },
    view: {
      layout: "org",
      template: "position",
      // Dragging a position onto another (held there until it is marked) makes it report to it.
      reparent: editable,
      // A selected reporting line has handles on its ends, to move them around the boxes,
      // and on its segments and bends, to route it.
      edge_handles: editable,
      selection: true,
      fit: true,
    },
    templates: { position: POSITION_TEMPLATE },
    styles: { nodes: { [POSITION_STYLE]: POSITION_SIZE } },
    nodes,
    edges,
  };
}

/** The positions reporting to `parentId` (null = the top), in their order. */
export function siblingsOf(positions: OrgPosition[], parentId: string | null): OrgPosition[] {
  return positions
    .filter((p) => p.parentId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
}

/** A position's place among its siblings (1 = first). */
export const placeOf = (positions: OrgPosition[], p: OrgPosition): number =>
  siblingsOf(positions, p.parentId).findIndex((s) => s.id === p.id) + 1;

/** The positions below `id` in the primary hierarchy. */
export function subordinatesOf(positions: OrgPosition[], id: string): OrgPosition[] {
  return positions
    .filter((p) => p.parentId === id)
    .flatMap((c) => [c, ...subordinatesOf(positions, c.id)]);
}

/**
 * The positions a position may report to (its primary manager): others that
 * are not below it and not assistants.
 */
export function possibleManagers(positions: OrgPosition[], p: OrgPosition): OrgPosition[] {
  const below = new Set(subordinatesOf(positions, p.id).map((s) => s.id));
  return positions.filter((m) => m.id !== p.id && !below.has(m.id) && !m.assistant);
}

/**
 * The positions that can be a 2nd or 3rd manager of a position: not itself,
 * its primary manager or one below it.
 */
export function possibleLineManagers(positions: OrgPosition[], p: OrgPosition): OrgPosition[] {
  const below = new Set(subordinatesOf(positions, p.id).map((s) => s.id));
  return positions.filter((m) => m.id !== p.id && m.id !== p.parentId && !below.has(m.id));
}

/**
 * How a position's subordinates are placed: a row (tree) or an indented
 * column (list); undefined = as the `org` layout does (`auto`).
 */
export function arrangementOf(
  positions: OrgPosition[],
  p: OrgPosition,
): "row" | "column" | undefined {
  if (!p.layout || p.layout === "auto") return undefined;
  const subordinates = positions.filter((s) => s.parentId === p.id && !s.assistant);
  const deeper = subordinates.some((s) => positions.some((x) => x.parentId === s.id));
  return isListLayout(p.layout, subordinates.length, deeper) ? "column" : "row";
}
