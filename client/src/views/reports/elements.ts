/** What can be added to a report: the user's own content, page setup, and the project's content. */
import {
  type ActivityNetwork,
  METRIC_TITLES,
  type Organization,
  METRIC_WIDGET_KINDS,
  type Plan,
  type ProductView,
  type ReportElement,
  type Timeline,
  type UUID,
  type WBSProject,
  reportElementTitle,
} from "@planning/shared";
import type { ContentKind } from "../../components/icons";

/** The project's content that elements refer to. */
export interface ReportSources {
  plans: Plan[];
  wbsProjects: WBSProject[];
  timelines: Timeline[];
  activityNetworks: ActivityNetwork[];
  productViews: ProductView[];
  organizations: Organization[];
}

/** One available element. `create` makes a new element for a report. */
export interface ElementChoice {
  key: string;
  label: string;
  icon: ContentKind;
  create(id: string): ReportElement;
}

/** What a new element shows: the project's only plan, WBS, …; with several, the user chooses. */
const onlyOne = (list: { id: UUID }[]): UUID | null => (list.length === 1 ? list[0]!.id : null);

const noPeriod = { rangeStart: null, rangeEnd: null };

/** The available elements in groups. */
export function elementChoices(s: ReportSources): { title: string; choices: ElementChoice[] }[] {
  return [
    {
      title: "Text and pictures",
      choices: [
        {
          key: "heading",
          label: "Heading",
          icon: "heading",
          create: (id) => ({ id, title: "", kind: "heading", level: 1 }),
        },
        {
          key: "text",
          label: "Text",
          icon: "text",
          create: (id) => ({ id, title: "", kind: "text", text: "" }),
        },
        {
          key: "picture",
          label: "Picture",
          icon: "picture",
          create: (id) => ({
            id,
            title: "",
            kind: "picture",
            image: null,
            width: 100,
            align: "left",
            caption: "",
          }),
        },
      ],
    },
    {
      title: "Pages",
      choices: [
        {
          key: "index",
          label: "Index",
          icon: "index",
          create: (id) => ({ id, title: "", kind: "index", levels: 3 }),
        },
        {
          key: "pageBreak",
          label: "Page break",
          icon: "pageBreak",
          create: (id) => ({ id, title: "", kind: "pageBreak", size: null, orientation: null }),
        },
        {
          key: "headerFooter",
          label: "Header and footer",
          icon: "headerFooter",
          // The footer reports have without this element.
          create: (id) => ({
            id,
            title: "",
            kind: "headerFooter",
            size: null,
            orientation: null,
            header: { left: "", center: "", right: "" },
            footer: { left: "$report $span", center: "", right: "Page $page of $pages" },
          }),
        },
        {
          key: "noFrontPage",
          label: "No front page",
          icon: "noFrontPage",
          create: (id) => ({ id, title: "", kind: "noFrontPage" }),
        },
      ],
    },
    {
      title: "Project content",
      choices: [
        {
          key: "plan",
          label: "Plan",
          icon: "plan",
          create: (id) => ({
            id,
            title: "",
            kind: "plan",
            planId: onlyOne(s.plans),
            baselineIds: [],
            ...noPeriod,
          }),
        },
        {
          key: "wbsGraph",
          label: "WBS",
          icon: "wbs",
          create: (id) => ({
            id,
            title: "",
            kind: "wbsGraph",
            wbsProjectId: onlyOne(s.wbsProjects),
            dependencies: false,
            caption: "",
          }),
        },
        {
          key: "workPackages",
          label: "Work packages",
          icon: "wbs",
          create: (id) => ({
            id,
            title: "",
            kind: "workPackages",
            wbsProjectId: onlyOne(s.wbsProjects),
          }),
        },
        {
          key: "timeline",
          label: "Timeline",
          icon: "timeline",
          create: (id) => ({ id, title: "", kind: "timeline", timelineId: onlyOne(s.timelines) }),
        },
        {
          key: "activityNetwork",
          label: "Activity network",
          icon: "activityNetwork",
          create: (id) => ({
            id,
            title: "",
            kind: "activityNetwork",
            activityNetworkId: onlyOne(s.activityNetworks),
          }),
        },
        {
          key: "orgChart",
          label: "Organization chart",
          icon: "organization",
          create: (id) => ({
            id,
            title: "",
            kind: "orgChart",
            organizationId: onlyOne(s.organizations),
            caption: "",
          }),
        },
      ],
    },
    {
      title: "Lists",
      choices: [
        {
          key: "taskList",
          label: "Task list",
          icon: "plan",
          create: (id) => ({
            id,
            title: "",
            kind: "taskList",
            planId: null,
            baselineIds: [],
            kinds: [],
            nameContains: "",
            ...noPeriod,
          }),
        },
        {
          key: "wbsList",
          label: "WBS list",
          icon: "wbs",
          create: (id) => ({
            id,
            title: "",
            kind: "wbsList",
            wbsProjectId: onlyOne(s.wbsProjects),
          }),
        },
        {
          key: "productList",
          label: "Product list",
          icon: "products",
          create: (id) => ({
            id,
            title: "",
            kind: "productList",
            viewId: null,
            configurations: true,
          }),
        },
        ...s.productViews.map((v): ElementChoice => ({
          key: `view:${v.id}`,
          label: v.name,
          icon: "productView",
          create: (id) => ({
            id,
            title: "",
            kind: "productList",
            viewId: v.id,
            configurations: true,
          }),
        })),
        {
          key: "memberList",
          label: "Member list",
          icon: "members",
          create: (id) => ({ id, title: "", kind: "memberList" }),
        },
        {
          key: "orgList",
          label: "Organization list",
          icon: "organization",
          create: (id) => ({
            id,
            title: "",
            kind: "orgList",
            organizationId: onlyOne(s.organizations),
          }),
        },
      ],
    },
    {
      title: "Project metrics",
      choices: METRIC_WIDGET_KINDS.map((metric) => ({
        key: `metric:${metric}`,
        label: METRIC_TITLES[metric],
        icon: "report",
        create: (id) => ({ id, title: "", kind: "metric", metric, range: "all" }),
      })),
    },
  ];
}

/** Elements the user fills in: their settings are open when they are added. */
export const needsInput = (e: ReportElement): boolean =>
  [
    ...["heading", "text", "picture", "pageBreak", "headerFooter"],
    ...["plan", "wbsGraph", "wbsList", "workPackages", "timeline", "activityNetwork"],
    ...["orgChart", "orgList"],
  ].includes(e.kind);

/** The name of an element in edit mode: its heading, or what it is. */
export function elementLabel(e: ReportElement, s: ReportSources): string {
  switch (e.kind) {
    case "text":
    case "picture": {
      const [name, text] = e.kind === "text" ? ["Text", e.text] : ["Picture", e.caption];
      const start = text.trim().split("\n")[0]!;
      const excerpt = start.length > 60 ? `${start.slice(0, 60).trimEnd()}…` : start;
      return e.title.trim() || (excerpt ? `${name}: ${excerpt}` : name);
    }
    case "pageBreak":
    case "headerFooter": {
      const name = e.kind === "pageBreak" ? "Page break" : "Header and footer";
      const format = [e.size, e.orientation].filter(Boolean).join(" ");
      return format ? `${name}: ${format}` : name;
    }
    case "noFrontPage":
      return "No front page";
    default:
      return e.title.trim() || defaultTitle(e, s);
  }
}

/** The heading an element gets when it has none of its own; "" for none. */
export function defaultTitle(e: ReportElement, s: ReportSources): string {
  const nameIn = (list: { id: string; name: string }[], id: string | null) =>
    list.find((x) => x.id === id)?.name ?? null;
  const source =
    e.kind === "plan" || e.kind === "taskList"
      ? nameIn(s.plans, e.planId)
      : e.kind === "wbsGraph" || e.kind === "wbsList" || e.kind === "workPackages"
        ? nameIn(s.wbsProjects, e.wbsProjectId)
        : e.kind === "timeline"
          ? nameIn(s.timelines, e.timelineId)
          : e.kind === "activityNetwork"
            ? nameIn(s.activityNetworks, e.activityNetworkId)
            : e.kind === "productList"
              ? nameIn(s.productViews, e.viewId)
              : e.kind === "orgChart" || e.kind === "orgList"
                ? nameIn(s.organizations, e.organizationId)
                : null;
  return reportElementTitle({ ...e, title: "" }, source);
}

export function elementIcon(e: ReportElement): ContentKind {
  switch (e.kind) {
    case "heading":
    case "text":
    case "picture":
    case "index":
    case "pageBreak":
    case "headerFooter":
    case "noFrontPage":
    case "activityNetwork":
      return e.kind;
    case "memberList":
      return "members";
    case "orgChart":
    case "orgList":
      return "organization";
    case "metric":
      return "report";
    case "plan":
    case "taskList":
      return "plan";
    case "wbsGraph":
    case "wbsList":
    case "workPackages":
      return "wbs";
    case "timeline":
      return "timeline";
    case "productList":
      return e.viewId ? "productView" : "products";
  }
}

/** Where a drop at height `y` goes in a list of items with these vertical middles. */
export const insertIndex = (middles: number[], y: number): number =>
  middles.filter((m) => m < y).length;

/** Insert a new element at `index`, or move the one with its id there. */
export function placeElement(
  elements: ReportElement[],
  element: ReportElement,
  index: number,
): ReportElement[] {
  const from = elements.findIndex((e) => e.id === element.id);
  const others = elements.filter((e) => e.id !== element.id);
  const at = from >= 0 && from < index ? index - 1 : index;
  return [...others.slice(0, at), element, ...others.slice(at)];
}
