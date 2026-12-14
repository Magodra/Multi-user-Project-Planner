/**
 * Reports: a name and an ordered list of elements. Most show one piece of the
 * project (a plan, a WBS, a timeline, a metric, a list of tasks or products):
 * they refer to it and hold their own settings, and the content is read when
 * the report is run. Others are the user's own content (headings, text,
 * pictures), or set up the pages (index, page breaks, headers and footers).
 */
import type {
  IsoDateTime,
  ItemKind,
  MetricRange,
  MetricWidgetKind,
  UUID,
  Versioned,
} from "./types.js";

interface ElementBase {
  /** Unique within the report. */
  id: string;
  /** Heading in the report; empty = the default (`reportElementTitle`). */
  title: string;
}

/** Tasks overlapping these days (inclusive); null = open. */
interface Period {
  rangeStart: IsoDateTime | null;
  rangeEnd: IsoDateTime | null;
}

/** One of the Project panel's metric widgets. `range` is for the graphs. */
export interface MetricElement extends ElementBase {
  kind: "metric";
  metric: MetricWidgetKind;
  range: MetricRange;
}

/** A plan as a Gantt chart, with baselines as thin bars below the tasks. */
export interface PlanElement extends ElementBase, Period {
  kind: "plan";
  /** Null until one is chosen; the same for the other elements that show one source. */
  planId: UUID | null;
  baselineIds: UUID[];
}

/** A WBS as an indented list of its elements. */
export interface WBSListElement extends ElementBase {
  kind: "wbsList";
  wbsProjectId: UUID | null;
}

/**
 * The project's work packages, in the order and with the codes of a WBS: a
 * table for each with its code, title, progress, description, dependencies,
 * connected tasks and products.
 */
export interface WorkPackagesElement extends ElementBase {
  kind: "workPackages";
  wbsProjectId: UUID | null;
}

/** A WBS as its panel draws it: the WBS on top and its elements below. */
export interface WBSGraphElement extends ElementBase {
  kind: "wbsGraph";
  wbsProjectId: UUID | null;
  /** Also draw the dependencies between the elements. */
  dependencies: boolean;
  /** Shown below the figure; "" for none. */
  caption: string;
}

export interface TimelineElement extends ElementBase {
  kind: "timeline";
  timelineId: UUID | null;
}

/** An activity network: its elements joined by their dependencies. */
export interface ActivityNetworkElement extends ElementBase {
  kind: "activityNetwork";
  activityNetworkId: UUID | null;
}

/** A table of tasks: of one plan, or (planId null) of every plan in the project. */
export interface TaskListElement extends ElementBase, Period {
  kind: "taskList";
  planId: UUID | null;
  /** Baselines to compare with: their end dates and the variance. */
  baselineIds: UUID[];
  /** Empty = every kind. */
  kinds: ItemKind[];
  nameContains: string;
}

/** A table of products: those of a saved product view, or (viewId null) all of them. */
export interface ProductListElement extends ElementBase {
  kind: "productList";
  viewId: UUID | null;
  /** One row per configuration identifier, with its creation date and uses. */
  configurations: boolean;
}

/** A table of the project's members with their roles. */
export interface MemberListElement extends ElementBase {
  kind: "memberList";
}

/** An organization as a chart: positions with their holders, departments and reporting lines. */
export interface OrgChartElement extends ElementBase {
  kind: "orgChart";
  organizationId: UUID | null;
  /** Shown below the figure; "" for none. */
  caption: string;
}

/** An organization as a table: a row per position, in the order of the chart. */
export interface OrgListElement extends ElementBase {
  kind: "orgList";
  organizationId: UUID | null;
}

/** 1 = chapter. The headings of other elements are on level 2. */
export type HeadingLevel = 1 | 2 | 3;

/** A heading of its own: `title` is its text. */
export interface HeadingElement extends ElementBase {
  kind: "heading";
  level: HeadingLevel;
}

/** Plain text; line breaks are kept. */
export interface TextElement extends ElementBase {
  kind: "text";
  text: string;
}

export const PICTURE_WIDTHS = [25, 50, 75, 100] as const;

export interface PictureElement extends ElementBase {
  kind: "picture";
  /** A JPEG data URL (the client converts the uploaded file); null until one is chosen. */
  image: string | null;
  /** Percent of the width between the margins. */
  width: (typeof PICTURE_WIDTHS)[number];
  align: CellName;
  /** Shown below the picture; "" for none. */
  caption: string;
}

/** Page sizes in PDF points, portrait. */
export const PAGE_SIZES = {
  A3: [842, 1191],
  A4: [595, 842],
  A5: [420, 595],
  Letter: [612, 792],
  Legal: [612, 1008],
} as const;
export type PageSize = keyof typeof PAGE_SIZES;
export type PageOrientation = "portrait" | "landscape";

/** The format of pages, until another element changes it; null = as before. */
export interface PageSetup {
  size: PageSize | null;
  orientation: PageOrientation | null;
}

/**
 * Starts a new page in the PDF. As the first page break, with no content
 * before it, it sets up the first page instead.
 */
export interface PageBreakElement extends ElementBase, PageSetup {
  kind: "pageBreak";
}

/** The report's headings, with their page numbers in the PDF. */
export interface IndexElement extends ElementBase {
  kind: "index";
  /** Headings down to this level. */
  levels: HeadingLevel;
}

export const CELL_NAMES = ["left", "center", "right"] as const;
export type CellName = (typeof CELL_NAMES)[number];
/** The three areas of a page header or footer: text with variables (`REPORT_VARIABLES`). */
export type HeaderCells = Record<CellName, string>;

/**
 * Page header and footer of the PDF, and the format of their pages: from the
 * page break before the element (or the first page) until a page break
 * followed by another one.
 */
export interface HeaderFooterElement extends ElementBase, PageSetup {
  kind: "headerFooter";
  header: HeaderCells;
  footer: HeaderCells;
}

/** The front page is not in the report: page numbers start at 2. */
export interface NoFrontPageElement extends ElementBase {
  kind: "noFrontPage";
}

export type ReportElement =
  | HeadingElement
  | TextElement
  | PictureElement
  | PageBreakElement
  | IndexElement
  | HeaderFooterElement
  | NoFrontPageElement
  | MetricElement
  | PlanElement
  | WBSGraphElement
  | WBSListElement
  | WorkPackagesElement
  | TimelineElement
  | ActivityNetworkElement
  | TaskListElement
  | ProductListElement
  | MemberListElement
  | OrgChartElement
  | OrgListElement;

export type ReportListElement =
  WBSListElement | TaskListElement | ProductListElement | MemberListElement | OrgListElement;

export type ReportFormat = "html" | "pdf" | "csv";

export interface ReportDefinition extends Versioned {
  projectId: UUID;
  name: string;
  /** In the order they are shown. */
  elements: ReportElement[];
}

export const METRIC_TITLES: Record<MetricWidgetKind, string> = {
  statistics: "Project statistics",
  wbsSize: "WBS size",
  taskSize: "Task size",
  productSize: "Product size",
  resourceSize: "Resource size",
};

/** Lists are plain tables, so they can be exported as CSV. */
export const isListElement = (e: ReportElement): e is ReportListElement =>
  e.kind === "wbsList" ||
  e.kind === "taskList" ||
  e.kind === "productList" ||
  e.kind === "memberList" ||
  e.kind === "orgList";

/** Elements that only set up the pages of the PDF, or follow from the other elements. */
const isLayoutElement = (e: ReportElement) =>
  e.kind === "pageBreak" ||
  e.kind === "headerFooter" ||
  e.kind === "noFrontPage" ||
  e.kind === "index";

/** The list a whole report can be exported as in CSV: its only content, if that is a list. */
export function csvElementOf(report: Pick<ReportDefinition, "elements">): ReportListElement | null {
  const [only, ...more] = report.elements.filter((e) => !isLayoutElement(e));
  return only && more.length === 0 && isListElement(only) ? only : null;
}

/** What `$name` stands for in headers and footers; those marked `anywhere` also in headings, texts and captions. */
export const REPORT_VARIABLES = [
  { name: "page", text: "the page number" },
  { name: "pages", text: "the number of pages" },
  { name: "date", text: "the date of the report", anywhere: true },
  { name: "report", text: "the report's name", anywhere: true },
  { name: "project", text: "the project's name", anywhere: true },
  {
    name: "baseline",
    text: "the baselines the report compares with, or the one it shows",
    anywhere: true,
  },
  { name: "user", text: "who made the report", anywhere: true },
  { name: "span", text: "joins the area with the next one" },
] as const satisfies { name: string; text: string; anywhere?: true }[];

/** The text with the known variables filled in; others are left as they are. */
export const fillVariables = (text: string, values: Record<string, string>): string =>
  text.replace(/\$([a-z]+)/gi, (all, name: string) => values[name.toLowerCase()] ?? all);

export interface JoinedCell {
  /** First and last area it covers (0 = left, 2 = right). */
  from: number;
  to: number;
  align: CellName;
  text: string;
}

/**
 * The areas of a header or footer, those with `$span` joined with the next.
 * Joined areas hold the text of all, aligned like the first one with text.
 */
export function joinCells(cells: HeaderCells): JoinedCell[] {
  const joined: JoinedCell[] = [];
  for (let from = 0; from < CELL_NAMES.length; from++) {
    let to = from;
    while (to < CELL_NAMES.length - 1 && /\$span(?![a-z])/i.test(cells[CELL_NAMES[to]!])) to++;
    const texts = CELL_NAMES.slice(from, to + 1).map((name) => ({
      name,
      text: cells[name].replace(/[ \t]*\$span(?![a-z])[ \t]*/gi, " ").trim(),
    }));
    const filled = texts.filter((t) => t.text);
    joined.push({
      from,
      to,
      align: (filled[0] ?? texts[0]!).name,
      text: filled.map((t) => t.text).join(" "),
    });
    from = to;
  }
  return joined;
}

/**
 * The heading of an element, "" for none. `sourceName`: the name of the plan, WBS,
 * timeline, activity network or product view it shows; null for none.
 */
export function reportElementTitle(element: ReportElement, sourceName: string | null): string {
  if (element.title.trim()) return element.title.trim();
  switch (element.kind) {
    case "metric":
      return METRIC_TITLES[element.metric];
    case "plan":
      return sourceName ? `Plan: ${sourceName}` : "Plan";
    case "wbsList":
      return sourceName ? `WBS list: ${sourceName}` : "WBS list";
    case "wbsGraph":
      return sourceName ? `WBS: ${sourceName}` : "WBS";
    case "workPackages":
      return sourceName ? `Work packages: ${sourceName}` : "Work packages";
    case "timeline":
      return sourceName ? `Timeline: ${sourceName}` : "Timeline";
    case "activityNetwork":
      return sourceName ? `Activity network: ${sourceName}` : "Activity network";
    case "taskList":
      return sourceName ? `Tasks: ${sourceName}` : "Task list";
    case "productList":
      return sourceName ? `Products: ${sourceName}` : "Product list";
    case "memberList":
      return "Member list";
    case "orgChart":
      return sourceName ? `Organization: ${sourceName}` : "Organization chart";
    case "orgList":
      return sourceName ? `Organization list: ${sourceName}` : "Organization list";
    case "index":
      return "Index";
    case "heading":
      return "Heading";
    case "text":
    case "picture":
    case "pageBreak":
    case "headerFooter":
    case "noFrontPage":
      return "";
  }
}
