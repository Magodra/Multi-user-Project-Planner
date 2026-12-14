/**
 * Reports (CLAUDE.md §8). A ReportDefinition's elements are turned into a
 * ReportDocument, then rendered. Same definition + same data = same output:
 * nothing depends on storage ordering. Only the metric graphs (they end
 * today), the today line in plans and the variables $date and $user depend on
 * when and by whom it is run.
 */
import {
  lineLabelOf,
  type ActivityNetwork,
  type Baseline,
  type BaselineItem,
  type CreateReportInput,
  type HeaderFooterElement,
  type ItemKind,
  METRIC_TITLES,
  type MetricElement,
  PRODUCT_TYPE_LABELS,
  type NoFrontPageElement,
  type PageBreakElement,
  type PageOrientation,
  type PageSize,
  type MemberListElement,
  type OrgChartElement,
  type OrgListElement,
  type Organization,
  type Plan,
  type PlanElement,
  type ProductListElement,
  type ReportDefinition,
  type ReportElement,
  type ReportResult,
  type RunReportInput,
  type TaskListElement,
  type UpdateReportInput,
  addCalendarUnits,
  compareIso,
  createdText,
  csvElementOf,
  dependencyLabel,
  fillVariables,
  formatDateKey,
  progressText,
  getItemKinds,
  isListElement,
  masterFirst,
  nowIso,
  predecessorText,
  productMatches,
  reportElementTitle,
  targetText,
  varianceInDays,
  wbsCodeText,
} from "@planning/shared";
import { ConflictError, ValidationError } from "../../domain/errors.js";
import { taskFinish } from "../../domain/products.js";
import {
  type ReportSource,
  normalizeReport,
  showsSource,
  showsTasksOf,
} from "../../domain/reports.js";
import { normalizeTimelineEntries } from "../../domain/timelines.js";
import type { StorageAdapter } from "../../storage/StorageAdapter.js";
import type { AccessService } from "../AccessService.js";
import type { ActivityNetworkService } from "../activityNetworkService.js";
import type { AuditService } from "../AuditService.js";
import type { BaselineService } from "../BaselineService.js";
import type { EventBus } from "../events.js";
import type { MetricsService } from "../MetricsService.js";
import type { PlanService } from "../PlanService.js";
import type { ProductService } from "../ProductService.js";
import type { ProjectService } from "../ProjectService.js";
import type { UserService } from "../UserService.js";
import { type ServiceContext, mustGet, newMeta, touch } from "../support.js";
import type { WBSService } from "../wbsService.js";
import {
  type Block,
  type PageAreas,
  type RecordField,
  type Part,
  type ReportDocument,
  type Section,
  type TableCell,
  type TableColumn,
  figureWidth,
  pageFormat,
  readJpeg,
} from "./document.js";
import { type TimelineFigureItem, ganttDrawing, sizeDrawing, timelineDrawing } from "./figures.js";
import { renderHtml } from "./html.js";
import { type NetworkNode, networkDrawing } from "./network.js";
import { renderPdf } from "./pdf.js";
import { wbsDrawing } from "./wbsFigure.js";
import { type OrgFigurePosition, orgDrawing } from "./orgFigure.js";
import type { OrganizationService } from "../OrganizationService.js";

/** A task as reports show it, with its values in the compared baselines. */
interface TaskRow {
  plan: string;
  number: string;
  name: string;
  depth: number;
  kind: ItemKind;
  item: BaselineItem;
  compared: (BaselineItem | null)[];
}

/** Elements with content of their own; the others set up pages. */
type ContentElement = Exclude<
  ReportElement,
  PageBreakElement | HeaderFooterElement | NoFrontPageElement
>;

/** A section without its level. */
type Content = Omit<Section, "level">;

/** One run of a report. */
interface RunContext {
  ctx: ServiceContext;
  projectId: string;
  asOf: Baseline | null;
  now: string;
  variables: Record<string, string>;
}

/** On every page of a report without a header and footer element. */
const DEFAULT_AREAS: PageAreas = {
  header: { left: "", center: "", right: "" },
  footer: { left: "$report $span", center: "", right: "Page $page of $pages" },
};

const KIND_LABELS: Record<ItemKind, string> = {
  task: "Task",
  milestone: "Milestone",
  activity: "Activity",
};

export class ReportService {
  constructor(
    private readonly storage: StorageAdapter,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    private readonly sources: {
      plans: PlanService;
      baselines: BaselineService;
      wbs: WBSService;
      products: ProductService;
      metrics: MetricsService;
      activityNetwork: ActivityNetworkService;
      projects: ProjectService;
      users: UserService;
      organizations: OrganizationService;
    },
  ) {}

  async list(ctx: ServiceContext, projectId: string): Promise<ReportDefinition[]> {
    await this.access.require(ctx, projectId, null, "project.read");
    return (await this.storage.query("reportDefinition", { projectId }))
      .map(normalizeReport)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async get(ctx: ServiceContext, id: string): Promise<ReportDefinition> {
    const def = normalizeReport(await mustGet(this.storage, "reportDefinition", id));
    await this.access.require(ctx, def.projectId, null, "project.read");
    return def;
  }

  async create(
    ctx: ServiceContext,
    projectId: string,
    input: CreateReportInput,
  ): Promise<ReportDefinition> {
    await this.access.require(ctx, projectId, null, "project.read");
    const { name, elements } = input;
    const def: ReportDefinition = { ...newMeta(ctx), projectId, name, elements };
    const saved = await this.storage.transaction(async (tx) => {
      const r = await tx.save("reportDefinition", def);
      await this.record(tx, ctx, def, "create");
      return r;
    });
    this.emit(def, "create");
    return saved;
  }

  async update(
    ctx: ServiceContext,
    id: string,
    input: UpdateReportInput,
  ): Promise<ReportDefinition> {
    const def = await this.get(ctx, id);
    if (def.version !== input.version)
      throw new ConflictError("Report was changed by someone else");
    const { name, elements } = input;
    const saved = await this.storage.transaction(async (tx) => {
      const r = await tx.save("reportDefinition", touch(def, ctx, { name, elements }));
      await this.record(tx, ctx, r, "update");
      return r;
    });
    this.emit(def, "update");
    return saved;
  }

  async delete(ctx: ServiceContext, id: string): Promise<void> {
    const def = await this.get(ctx, id);
    await this.storage.transaction(async (tx) => {
      await tx.delete("reportDefinition", id, def.version);
      await this.record(tx, ctx, def, "delete");
    });
    this.emit(def, "delete");
  }

  private record(
    tx: StorageAdapter,
    ctx: ServiceContext,
    def: ReportDefinition,
    action: string,
  ): Promise<void> {
    return this.audit.record(tx, ctx, {
      projectId: def.projectId,
      entityType: "reportDefinition",
      entityId: def.id,
      action,
      details: { name: def.name },
    });
  }

  private emit(def: ReportDefinition, action: string): void {
    this.events.emit({
      projectId: def.projectId,
      entityType: "reportDefinition",
      entityId: def.id,
      action,
      planIds: [],
    });
  }

  /**
   * Run the report, or one of its elements (`elementId`). CSV is for lists: a
   * list element, or a report whose only content is a list.
   */
  async run(
    ctx: ServiceContext,
    id: string,
    input: RunReportInput,
    now = nowIso(),
  ): Promise<ReportResult> {
    const def = await this.get(ctx, id);
    const element = input.elementId ? def.elements.find((e) => e.id === input.elementId) : null;
    if (element === undefined) throw new ValidationError("The report has no such element");
    const list = element ?? csvElementOf(def);
    if (input.format === "csv" && !(list && isListElement(list)))
      throw new ValidationError(
        "Only lists can be exported as CSV: choose a list in the report, or use PDF",
      );
    const doc = await this.buildDocument(
      ctx,
      element ? { ...def, elements: [element] } : def,
      input.asOfBaselineId,
      now,
    );
    const sections = doc.parts.flatMap((p) => p.sections);
    const name = element ? `${def.name} ${sections[0]?.title ?? ""}`.trim() : def.name;
    const base = name.replace(/[^A-Za-z0-9_-]+/g, "_") || "report";
    switch (input.format) {
      case "html":
        return {
          contentType: "text/html; charset=utf-8",
          fileName: `${base}.html`,
          body: renderHtml(doc),
          encoding: "utf8",
        };
      case "csv":
        return {
          contentType: "text/csv; charset=utf-8",
          fileName: `${base}.csv`,
          body: renderCsv(sections.find((s) => s.csv)?.csv ?? []),
          encoding: "utf8",
        };
      case "pdf":
        return {
          contentType: "application/pdf",
          fileName: `${base}.pdf`,
          body: renderPdf(doc).toString("base64"),
          encoding: "base64",
        };
    }
  }

  private async buildDocument(
    ctx: ServiceContext,
    def: ReportDefinition,
    asOfBaselineId: string | null,
    now: string,
  ): Promise<ReportDocument> {
    const asOf = asOfBaselineId ? await mustGet(this.storage, "baseline", asOfBaselineId) : null;
    if (
      asOf &&
      !(asOf.projectId === def.projectId && def.elements.some((e) => showsTasksOf(e, asOf.planId)))
    )
      throw new ValidationError("Baseline is not from a plan in this report");
    const variables = await this.variables(ctx, def, asOf, now);
    const rc: RunContext = { ctx, projectId: def.projectId, asOf, now, variables };

    let size: PageSize = "A4";
    let orientation: PageOrientation = "landscape";
    const newPart = (areas: PageAreas | null): Part => ({
      format: pageFormat(size, orientation),
      areas,
      setsAreas: false,
      sections: [],
    });
    const ownAreas = def.elements.some((e) => e.kind === "headerFooter");
    let part = newPart(ownAreas ? null : DEFAULT_AREAS);
    const parts = [part];
    const contents = new Map<Part, ContentElement[]>([[part, []]]);
    let hasPageBreak = false;
    // The formats first: figures are as wide as the page they are on.
    for (const e of def.elements) {
      if (e.kind === "pageBreak" || e.kind === "headerFooter") {
        size = e.size ?? size;
        orientation = e.orientation ?? orientation;
      }
      if (e.kind === "pageBreak") {
        // With no content before it, the first page break sets up the first page.
        if (!hasPageBreak && contents.get(part)!.length === 0)
          part.format = pageFormat(size, orientation);
        else {
          parts.push((part = newPart(part.areas)));
          contents.set(part, []);
        }
        hasPageBreak = true;
      } else if (e.kind === "headerFooter") {
        part.format = pageFormat(size, orientation);
        part.areas = { header: e.header, footer: e.footer };
        part.setsAreas = true;
      } else if (e.kind !== "noFrontPage") contents.get(part)!.push(e);
    }
    for (const [{ format, sections }, elements] of contents)
      for (const e of elements) {
        const { title, ...content } = await this.section(rc, e, figureWidth(format));
        sections.push({
          // Variables are for the user's own headings, not for names of plans.
          title: e.title.trim() ? fillVariables(title, variables) : title,
          level: e.kind === "heading" ? e.level : 2,
          ...content,
        });
      }
    return {
      title: def.name,
      parts,
      variables,
      firstPage: def.elements.some((e) => e.kind === "noFrontPage") ? 2 : 1,
    };
  }

  /** The values of the variables users can write in headings, text, page headers and footers. */
  private async variables(
    ctx: ServiceContext,
    def: ReportDefinition,
    asOf: Baseline | null,
    now: string,
  ): Promise<Record<string, string>> {
    const readable = new Set((await this.sources.plans.list(ctx, def.projectId)).map((p) => p.id));
    const baselines = asOf ? [asOf] : [];
    if (!asOf)
      for (const e of def.elements)
        if (e.kind === "plan" || e.kind === "taskList")
          for (const id of e.baselineIds) {
            const b = await this.storage.get("baseline", id);
            if (b && b.planId === e.planId) baselines.push(b);
          }
    const names = baselines.filter((b) => readable.has(b.planId)).map((b) => b.name);
    return {
      date: formatDateKey(now),
      // Also understood as "$data".
      data: formatDateKey(now),
      report: def.name,
      project: (await mustGet(this.storage, "project", def.projectId)).name,
      baseline: [...new Set(names)].join(", "),
      user: ctx.user.displayName,
    };
  }

  /**
   * One element's content. Content is limited to the report's own project
   * (whose read access is checked) and to plans the user can read; what is
   * gone or not readable is said in the report.
   */
  private async section(rc: RunContext, e: ContentElement, width: number): Promise<Content> {
    const { ctx, projectId, now, variables } = rc;
    const missing = (text: string): Content => ({
      title: reportElementTitle(e, null),
      blocks: [note(text)],
    });
    switch (e.kind) {
      case "heading":
        return { title: reportElementTitle(e, null), blocks: [] };
      case "text":
        return {
          title: reportElementTitle(e, null),
          blocks: e.text.trim()
            ? [{ type: "text", text: fillVariables(e.text.trimEnd(), variables) }]
            : [],
        };
      case "picture": {
        if (!e.image) return missing("No picture has been chosen.");
        const image = readJpeg(e.image);
        if (!image) return missing("This picture cannot be shown.");
        const title = reportElementTitle(e, null);
        const caption = captionText(e.caption, variables);
        const alt = title || caption || "Picture";
        return {
          title,
          blocks: [{ type: "picture", ...image, percent: e.width, align: e.align, alt, caption }],
        };
      }
      case "index":
        return {
          title: reportElementTitle(e, null),
          blocks: [{ type: "index", levels: e.levels }],
        };
      case "metric":
        return {
          title: reportElementTitle(e, null),
          blocks: await this.metric(ctx, projectId, e, now, width),
        };
      case "plan":
      case "taskList": {
        if (e.kind === "plan" && !e.planId) return missing("No plan has been chosen.");
        const readable = await this.sources.plans.list(ctx, projectId);
        const plans = e.planId ? readable.filter((p) => p.id === e.planId) : readable;
        if (e.planId && plans.length === 0)
          return missing("This plan does not exist, or you do not have access to it.");
        const title = reportElementTitle(e, e.planId ? plans[0]!.name : null);
        return { title, ...(await this.tasks(e, title, plans, rc, width)) };
      }
      case "wbsList":
      case "wbsGraph": {
        if (!e.wbsProjectId) return missing("No WBS has been chosen.");
        const wbs = await this.storage.get("wbsProject", e.wbsProjectId);
        if (wbs?.projectId !== projectId) return missing("This WBS does not exist.");
        const nodes = await this.sources.wbs.getElementTree(ctx, wbs.id);
        const title = reportElementTitle(e, wbs.name);
        const description = wbs.description ? [note(wbs.description)] : [];
        if (e.kind === "wbsGraph") {
          if (nodes.length === 0) return { title, blocks: [...description, note("No elements.")] };
          const dependencies = e.dependencies
            ? await this.sources.wbs.listDependencies(ctx, wbs.id)
            : [];
          const drawing = wbsDrawing(
            title,
            { code: String(wbs.projectNumber), title: wbs.name },
            nodes.map((n) => ({
              id: n.id,
              parentId: n.parentId ?? null,
              code: wbsCodeText(n),
              title: n.title,
              summary: !n.isWorkPackage,
            })),
            dependencies.map((d) => ({
              from: d.fromElementId,
              to: d.toElementId,
              label: dependencyLabel(d),
            })),
            width,
          );
          return {
            title,
            blocks: [
              ...description,
              { type: "figure", drawing, caption: captionText(e.caption, variables) },
            ],
          };
        }
        const columns = ["Code", "Title", "Type", "Description"];
        const rows = nodes.map((n): TableCell[] => [
          cell(wbsCodeText(n)),
          {
            text: n.title,
            // Full codes have one part per level.
            indent: n.calculatedWBSCode.split(".").length - 1,
            bold: !n.isWorkPackage,
          },
          cell(n.isWorkPackage ? "Work package" : "Summary"),
          cell(n.description ?? ""),
        ]);
        return {
          title,
          blocks: [...description, table(columns, rows, "No elements.")],
          csv: [columns, ...rows.map((r) => r.map((c) => c.text))],
        };
      }
      case "workPackages": {
        if (!e.wbsProjectId) return missing("No WBS has been chosen.");
        const wbs = await this.storage.get("wbsProject", e.wbsProjectId);
        if (wbs?.projectId !== projectId) return missing("This WBS does not exist.");
        return {
          title: reportElementTitle(e, wbs.name),
          blocks: await this.workPackages(ctx, projectId, wbs.id),
        };
      }
      case "timeline": {
        if (!e.timelineId) return missing("No timeline has been chosen.");
        const t = await this.storage.get("timeline", e.timelineId);
        if (t?.projectId !== projectId) return missing("This timeline does not exist.");
        const items: TimelineFigureItem[] = [];
        for (const entry of normalizeTimelineEntries(t.entries)) {
          // Entries can be tasks of other projects.
          const task = await this.storage.get("task", entry.itemId);
          if (!task || !(await this.access.canDo(ctx, task.projectId, task.planId, "plan.read")))
            continue;
          items.push({
            rowId: entry.rowId,
            placement: entry.placement,
            line: entry.line,
            name: task.name,
            start: task.start,
            end: task.end,
            finish: taskFinish(task),
          });
        }
        return {
          title: reportElementTitle(e, t.name),
          blocks: [{ type: "figure", drawing: timelineDrawing(t, items, width) }],
        };
      }
      case "activityNetwork": {
        if (!e.activityNetworkId) return missing("No activity network has been chosen.");
        const network = await this.storage.get("activityNetwork", e.activityNetworkId);
        if (network?.projectId !== projectId)
          return missing("This activity network does not exist.");
        const title = reportElementTitle(e, network.name);
        const blocks = network.description ? [note(network.description)] : [];
        const drawing = await this.network(ctx, title, network, width);
        return { title, blocks: [...blocks, drawing] };
      }
      case "productList":
        return this.products(ctx, projectId, e, missing);
      case "memberList":
        return this.members(ctx, projectId, e);
      case "orgChart":
      case "orgList": {
        if (!e.organizationId) return missing("No organization has been chosen.");
        const organization = await this.storage.get("organization", e.organizationId);
        if (organization?.projectId !== projectId)
          return missing("This organization does not exist.");
        return this.organization(ctx, organization, e, width, variables);
      }
    }
  }

  /** An organization as a chart, or as a table with a row per position. */
  private async organization(
    ctx: ServiceContext,
    organization: Organization,
    e: OrgChartElement | OrgListElement,
    width: number,
    variables: Record<string, string>,
  ): Promise<Content> {
    const { organizations } = this.sources;
    const positions = await organizations.positions(ctx, organization.id);
    const departments = new Map(
      (await organizations.departments(ctx, organization.projectId)).map((d) => [d.id, d]),
    );
    const users = new Map((await this.sources.users.list(ctx)).map((u) => [u.id, u]));
    const byId = new Map(positions.map((p) => [p.id, p]));
    const title = reportElementTitle(e, organization.name);
    const description = organization.description ? [note(organization.description)] : [];
    const holder = (userId: string | null) =>
      userId ? (users.get(userId)?.displayName ?? "Unknown user") : null;

    if (e.kind === "orgChart") {
      if (positions.length === 0) return { title, blocks: [...description, note("No positions.")] };
      // Each picture read once, so the PDF holds it once.
      const pictures = new Map<string, OrgFigurePosition["picture"]>();
      const pictureOf = (userId: string | null) => {
        const href = userId ? users.get(userId)?.picture : null;
        if (!userId || !href?.startsWith("data:image/jpeg")) return null;
        if (!pictures.has(userId)) {
          const image = readJpeg(href);
          pictures.set(userId, image ? { href, image } : null);
        }
        return pictures.get(userId) ?? null;
      };
      const drawing = orgDrawing(
        title,
        positions.map((p): OrgFigurePosition => {
          const name = holder(p.userId);
          const department = p.departmentId ? departments.get(p.departmentId) : undefined;
          return {
            id: p.id,
            parentId: p.parentId,
            assistant: p.assistant,
            title: p.title,
            name,
            initials: name ? initialsOf(name) : "",
            picture: pictureOf(p.userId),
            department: department
              ? { name: department.name, color: department.color, style: department.style }
              : null,
            reportsTo: p.reportsTo,
            ...(p.layout && { layout: p.layout }),
          };
        }),
        width,
        organization,
      );
      return {
        title,
        blocks: [
          ...description,
          { type: "figure", drawing, caption: captionText(e.caption, variables) },
        ],
      };
    }

    const depthOf = (id: string): number => {
      let depth = 0;
      for (let p = byId.get(id); p?.parentId && byId.has(p.parentId); p = byId.get(p.parentId))
        depth++;
      return depth;
    };
    const positionText = (id: string | null) => {
      const p = id ? byId.get(id) : undefined;
      if (!p) return "";
      const name = holder(p.userId);
      return name ? `${p.title} (${name})` : p.title;
    };
    const linesOf = (p: (typeof positions)[number], level: 2 | 3) =>
      p.reportsTo
        .filter((l) => l.level === level)
        .map((l) => positionText(l.managerId))
        .join("; ");
    const columns = [
      "Position",
      "Name",
      "Department",
      "Reports to",
      lineLabelOf(organization, 2),
      lineLabelOf(organization, 3),
      "Email",
      "Phone",
    ];
    const rows = positions.map((p) => {
      const user = p.userId ? users.get(p.userId) : undefined;
      return {
        depth: depthOf(p.id),
        values: [
          p.assistant ? `${p.title} (assistant)` : p.title,
          holder(p.userId) ?? "Vacant",
          (p.departmentId && departments.get(p.departmentId)?.name) || "",
          positionText(p.parentId),
          linesOf(p, 2),
          linesOf(p, 3),
          user?.email ?? "",
          user?.phone ?? "",
        ],
      };
    });
    return {
      title,
      blocks: [
        ...description,
        table(
          columns,
          rows.map(({ depth, values }) =>
            values.map((text, i): TableCell => (i === 0 ? { text, indent: depth } : cell(text))),
          ),
          "No positions.",
        ),
      ],
      csv: [columns, ...rows.map((r) => r.values)],
    };
  }

  private async metric(
    ctx: ServiceContext,
    projectId: string,
    e: MetricElement,
    now: string,
    width: number,
  ): Promise<Block[]> {
    const m = await this.sources.metrics.projectMetrics(ctx, projectId);
    const graph = (
      history: typeof m.taskHistory,
      unit: string,
      part?: { history: typeof m.taskHistory; label: string },
    ): Block[] =>
      history.length > 0
        ? [
            {
              type: "figure",
              drawing: sizeDrawing(
                METRIC_TITLES[e.metric],
                history,
                e.range,
                formatDateKey(now),
                width,
                part && { ...part, unit: unit[0]!.toUpperCase() + unit.slice(1) },
              ),
            },
          ]
        : [note(`No ${unit} yet.`)];
    switch (e.metric) {
      case "statistics":
        return [
          {
            type: "stats",
            items: [
              { label: "Tasks", value: m.tasks },
              { label: "Work packages", value: m.workPackages },
              { label: "Products", value: m.products },
              { label: "Positions", value: m.positions },
            ],
          },
        ];
      case "wbsSize":
        return graph(m.workPackageHistory, "work packages", {
          history: m.completedWorkPackageHistory,
          label: "Completed",
        });
      case "taskSize":
        return graph(m.taskHistory, "tasks", {
          history: m.completedTaskHistory,
          label: "Completed",
        });
      case "productSize":
        return graph(m.productHistory, "products", {
          history: m.completedProductHistory,
          label: "Completed",
        });
      case "resourceSize":
        return graph(m.positionHistory, "positions", {
          history: m.heldPositionHistory,
          label: "With a resource",
        });
    }
  }

  private async tasks(
    e: PlanElement | TaskListElement,
    title: string,
    plans: Plan[],
    { ctx, asOf, now }: RunContext,
    width: number,
  ): Promise<Omit<Content, "title">> {
    // Baselines belong to one plan, so only a single plan is compared.
    const baselines: Baseline[] = [];
    if (e.planId)
      for (const id of e.baselineIds) {
        const b = await this.storage.get("baseline", id);
        if (b?.planId === e.planId) baselines.push(b);
      }
    const rows: TaskRow[] = [];
    for (const plan of plans)
      rows.push(...(await this.planRows(plan, asOf?.planId === plan.id ? asOf : null, baselines)));
    const shown = rows.filter(
      ({ item, kind }) =>
        inPeriod(item, e.rangeStart, e.rangeEnd) &&
        (e.kind === "plan" ||
          ((e.kinds.length === 0 || e.kinds.includes(kind)) &&
            item.name.toLowerCase().includes(e.nameContains.trim().toLowerCase()))),
    );
    const notes = [
      asOf && plans.some((p) => p.id === asOf.planId) ? `As of baseline ${asOf.name}.` : "",
      e.rangeStart || e.rangeEnd
        ? `Period: ${e.rangeStart ? formatDateKey(e.rangeStart) : "…"} – ${e.rangeEnd ? formatDateKey(e.rangeEnd) : "…"}.`
        : "",
    ].filter(Boolean);
    const intro = notes.length > 0 ? [note(notes.join(" "))] : [];

    if (e.kind === "plan") {
      if (shown.length === 0) return { blocks: [...intro, note("No tasks.")] };
      const view = await this.sources.plans.getView(ctx, plans[0]!.id);
      // Requests and dependency problems are about the live plan, not a baseline.
      const live = asOf?.planId !== e.planId;
      const violated = new Set(live ? view.dependencyIssues.map((i) => i.dependencyId) : []);
      const pending = new Set(live ? view.pendingItemIds : []);
      const own = new Map(view.items.map((t) => [t.id, t]));
      const used = new Map(view.references.map((r) => [r.itemId, r]));
      const drawing = ganttDrawing(
        {
          label: title,
          rows: shown.map((r) => {
            const { itemId, start, end, duration, granularity } = r.item;
            const reference = used.get(itemId);
            const rejected = (reference ?? own.get(itemId))?.agreementState === "REJECTED";
            return {
              id: itemId,
              number: r.number,
              name: r.name,
              depth: r.depth,
              kind: reference?.itemKind ?? r.kind,
              start,
              end,
              duration: `${duration} ${granularity}`,
              predecessors: predecessorText(view, itemId),
              use: reference
                ? "reference"
                : own.get(itemId)?.ownership === "EXTERNAL"
                  ? "external"
                  : "internal",
              state: pending.has(itemId) ? "pending" : live && rejected ? "rejected" : null,
              progress: live ? ((reference?.item ?? own.get(itemId))?.progress ?? 0) : 0,
              proposals: live
                ? view.proposedChanges
                    .filter((p) => p.proposed.itemId === itemId)
                    .map((p) => p.proposed)
                : [],
              baselines: r.compared,
            };
          }),
          links: view.dependencies.map((d) => ({
            from: d.fromItemId,
            to: d.toItemId,
            type: d.type,
            violated: violated.has(d.id),
          })),
          baselineNames: baselines.map((b) => b.name),
          range: { start: e.rangeStart, end: e.rangeEnd },
          calendar: view.calendar,
          now,
        },
        width,
      );
      return { blocks: [...intro, { type: "figure", drawing }] };
    }

    const severalPlans = e.planId === null;
    const varianceOf = (r: TaskRow, i: number) => {
      const b = r.compared[i];
      return b ? varianceInDays(r.item.end, b.end) : null;
    };
    return {
      blocks: [
        ...intro,
        table(
          [
            ...(severalPlans ? ["Plan"] : []),
            { title: "ID", align: "right" },
            "Task",
            "Kind",
            "Start",
            "End",
            "Duration",
            ...baselines.flatMap((b): (string | TableColumn)[] => [
              `${b.name} end`,
              { title: "Variance", align: "right" },
            ]),
          ],
          shown.map((r) => [
            ...(severalPlans ? [cell(r.plan)] : []),
            cell(r.number),
            { text: r.name, indent: r.depth, bold: r.kind === "activity" },
            cell(KIND_LABELS[r.kind]),
            cell(formatDateKey(r.item.start)),
            cell(formatDateKey(taskFinish(r.item))),
            cell(`${r.item.duration} ${r.item.granularity}`),
            ...baselines.flatMap((_, i): TableCell[] => {
              const b = r.compared[i];
              const v = varianceOf(r, i);
              return [
                cell(b ? formatDateKey(taskFinish(b)) : ""),
                {
                  text: v === null ? "" : `${v > 0 ? "+" : ""}${v}d`,
                  ...(v ? { tone: v > 0 ? "late" : "early" } : {}),
                },
              ];
            }),
          ]),
          "No tasks.",
        ),
      ],
      csv: [
        [
          "Plan",
          "ID",
          "Task",
          "Level",
          "Kind",
          "Start",
          "End",
          "Duration",
          "Unit",
          ...baselines.flatMap((b) => [`${b.name} end`, `${b.name} variance (days)`]),
        ],
        ...shown.map((r) => [
          r.plan,
          r.number,
          r.name,
          r.depth + 1,
          KIND_LABELS[r.kind],
          formatDateKey(r.item.start),
          formatDateKey(taskFinish(r.item)),
          r.item.duration,
          r.item.granularity,
          ...baselines.flatMap((_, i) => {
            const b = r.compared[i];
            return [b ? formatDateKey(taskFinish(b)) : "", varianceOf(r, i) ?? ""];
          }),
        ]),
      ],
    };
  }

  /** A plan's tasks in the plan's order, live or as they were in a baseline. */
  private async planRows(
    plan: Plan,
    asOf: Baseline | null,
    baselines: Baseline[],
  ): Promise<TaskRow[]> {
    const items =
      asOf?.items ??
      (await this.sources.baselines.liveItems(this.storage, plan.projectId, plan.id));
    const own = await this.storage.query("task", { projectId: plan.projectId, planId: plan.id });
    const references = await this.storage.query("planItemReference", { planId: plan.id });
    const placed = new Map<string, { taskNumber?: number; sortOrder?: number; owner?: string }>(
      own.map((t) => [t.id, t]),
    );
    for (const r of references)
      placed.set(r.itemId, {
        taskNumber: r.taskNumber,
        sortOrder: r.sortOrder,
        owner: (await this.storage.get("plan", r.ownerPlanId))?.name ?? "another plan",
      });
    const kinds = getItemKinds(
      items.map((i) => ({ id: i.itemId, duration: i.duration, parentId: i.parentId })),
    );
    const compared = baselines.map((b) => new Map(b.items.map((i) => [i.itemId, i])));
    return inHierarchy(items, (id) => placed.get(id)?.sortOrder ?? Infinity).map(
      ({ item, depth }) => {
        const place = placed.get(item.itemId);
        return {
          plan: plan.name,
          number: place?.taskNumber ? String(place.taskNumber) : "",
          name: place?.owner ? `${item.name} (from ${place.owner})` : item.name,
          depth,
          kind: kinds.get(item.itemId)!,
          item,
          compared: compared.map((c) => c.get(item.itemId) ?? null),
        };
      },
    );
  }

  /**
   * A table for each work package, in the order and with the codes of a WBS:
   * code, title and progress; description; incoming and outgoing
   * dependencies; connected tasks (those in plans the user cannot read only
   * counted); input and output products.
   */
  private async workPackages(
    ctx: ServiceContext,
    projectId: string,
    wbsProjectId: string,
  ): Promise<Block[]> {
    const nodes = (await this.sources.wbs.getElementTree(ctx, wbsProjectId)).sort((a, b) =>
      compareCodes(a.calculatedWBSCode, b.calculatedWBSCode),
    );
    const packages = nodes.filter((n) => n.isWorkPackage);
    if (packages.length === 0) return [note("No work packages.")];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const dependencies = await this.sources.wbs.listDependencies(ctx, wbsProjectId);
    const products = new Map(
      (await this.sources.products.list(ctx, projectId)).map((p) => [p.id, p]),
    );
    // A WBS element links only products of its own project.
    const links = await this.storage.query("productLink", { projectId });
    const users = new Map((await this.sources.users.list(ctx)).map((u) => [u.id, u.displayName]));

    const field = (label: string, lines: string[], bold = false): RecordField =>
      lines.length > 0
        ? { label, text: lines.join("\n"), ...(bold && { bold }) }
        : { label, text: "None", muted: true };
    const elementText = (id: string) => {
      const n = byId.get(id);
      return n ? `${wbsCodeText(n)} ${n.title}` : "Another element";
    };
    const productLines = (id: string, direction: "INPUT" | "OUTPUT") =>
      links
        .filter((l) => l.wbsElementId === id && l.direction === direction)
        .map((l) => {
          const product = products.get(l.productId);
          const configuration = product?.configurations.find((c) => c.id === l.configurationId);
          const name = product?.title ?? "Another product";
          return configuration ? `${name} (${configuration.identifier})` : name;
        })
        .sort((a, b) => a.localeCompare(b));

    const blocks: Block[] = [];
    for (const wp of packages) {
      const { tasks, hidden } = await this.sources.wbs.tasksOfWorkPackage(ctx, wp.id);
      const taskLines = tasks.map((t) => {
        const [start, finish] = [formatDateKey(t.start), formatDateKey(t.finish)];
        const dates = start === finish ? start : `${start} – ${finish}`;
        return `${t.planName} ${t.taskNumber}: ${t.name} (${dates})`;
      });
      if (hidden > 0)
        taskLines.push(
          `${hidden} ${tasks.length > 0 ? "more " : ""}${hidden === 1 ? "task" : "tasks"} in plans you cannot read`,
        );
      const dependencyLines = (end: "fromElementId" | "toElementId") =>
        dependencies
          .filter((d) => d[end === "fromElementId" ? "toElementId" : "fromElementId"] === wp.id)
          .map((d) => `${elementText(d[end])} (${dependencyLabel(d)})`);
      blocks.push({
        type: "record",
        rows: [
          [
            field("WBS code", [wbsCodeText(wp)]),
            field("Title", [wp.title], true),
            field("Progress", [progressText(wp.progress)]),
          ],
          [field("Description", wp.description?.trim() ? [wp.description.trim()] : [])],
          [
            field(
              "Resources",
              (wp.resourceIds ?? []).map((id) => users.get(id) ?? "Unknown user"),
            ),
          ],
          [
            field("Incoming dependencies", dependencyLines("fromElementId")),
            field("Outgoing dependencies", dependencyLines("toElementId")),
          ],
          [field("Connected tasks", taskLines)],
          [
            field("Input products", productLines(wp.id, "INPUT")),
            field("Output products", productLines(wp.id, "OUTPUT")),
          ],
        ],
      });
    }
    return blocks;
  }

  /** What the Activity Network panel shows: the work packages, and the summary elements with links. */
  private async network(
    ctx: ServiceContext,
    label: string,
    network: ActivityNetwork,
    width: number,
  ): Promise<Block> {
    const wbsIds = network.wbsProjectId
      ? [network.wbsProjectId]
      : masterFirst(await this.sources.wbs.listWBSProjects(ctx, network.projectId)).map(
          (w) => w.id,
        );
    const dependencies = await this.sources.activityNetwork.getNetworkDependencies(ctx, network.id);
    const linked = new Set(dependencies.flatMap((d) => [d.fromElementId, d.toElementId]));
    // Work packages are in every WBS: each once, with its code in the master.
    const nodes = new Map<string, NetworkNode>();
    for (const id of wbsIds)
      for (const n of await this.sources.wbs.getElementTree(ctx, id))
        if (!nodes.has(n.id) && (n.isWorkPackage || linked.has(n.id)))
          nodes.set(n.id, {
            id: n.id,
            code: wbsCodeText(n),
            title: n.title,
            summary: !n.isWorkPackage,
          });
    if (nodes.size === 0) return note("No work packages.");
    const edges = dependencies.map((d) => ({
      from: d.fromElementId,
      to: d.toElementId,
      label: dependencyLabel(d),
    }));
    return { type: "figure", drawing: networkDrawing(label, [...nodes.values()], edges, width) };
  }

  /** A line per role, as in the Members panel. */
  private async members(
    ctx: ServiceContext,
    projectId: string,
    e: MemberListElement,
  ): Promise<Content> {
    const users = new Map((await this.sources.users.list(ctx)).map((u) => [u.id, u]));
    const plans = new Map(
      (await this.sources.plans.list(ctx, projectId)).map((p) => [p.id, p.name]),
    );
    const columns = ["Name", "Role", "Plan", "Email", "Phone"];
    const rows = (await this.sources.projects.listMembers(ctx, projectId))
      .map((m) => {
        const user = users.get(m.userId);
        // A plan the reader has no access to is not named.
        const plan = m.planId === null ? "All plans" : (plans.get(m.planId) ?? "Another plan");
        const name = user?.displayName ?? "Unknown user";
        const order = [name, m.userId, m.planId === null ? "0" : "1", plan, m.role];
        return { order, row: [name, m.role, plan, user?.email ?? "", user?.phone ?? ""] };
      })
      .sort((a, b) =>
        a.order.reduce((found, v, i) => found || v.localeCompare(b.order[i]!, "en"), 0),
      )
      .map((m) => m.row);
    return {
      title: reportElementTitle(e, null),
      blocks: [
        table(
          columns,
          rows.map((r) => r.map(cell)),
          "No members.",
        ),
      ],
      csv: [columns, ...rows],
    };
  }

  private async products(
    ctx: ServiceContext,
    projectId: string,
    e: ProductListElement,
    missing: (text: string) => Content,
  ): Promise<Content> {
    const view = e.viewId ? await this.storage.get("productView", e.viewId) : null;
    if (e.viewId && view?.projectId !== projectId)
      return missing("This product view does not exist.");
    const overview = (await this.sources.products.overview(ctx, projectId)).filter(
      (o) => !view || productMatches(o.product, view.filter),
    );
    const columns = e.configurations
      ? [
          "Product",
          "Type",
          "Source",
          "Progress",
          "Configuration",
          "Created",
          "Output of",
          "Input to",
        ]
      : ["Product", "Type", "Source", "Progress", "Description"];
    const rows = overview.flatMap(({ product: p, configurations }): string[][] => {
      const product = [
        p.title,
        PRODUCT_TYPE_LABELS[p.productType],
        p.source,
        progressText(p.progress ?? 0),
      ];
      if (!e.configurations) return [[...product, p.description]];
      // A product without configurations has a line too.
      return configurations.length > 0
        ? configurations.map((c) => [
            ...product,
            c.configuration?.identifier ?? "",
            createdText(c),
            c.outputs.map((u) => targetText(u.target)).join("; "),
            c.inputs.map((u) => targetText(u.target)).join("; "),
          ])
        : [[...product, "", "", "", ""]];
    });
    return {
      title: reportElementTitle(e, view?.name ?? null),
      blocks: [
        ...(view?.description ? [note(view.description)] : []),
        table(
          columns,
          rows.map((r) => r.map(cell)),
          "No products.",
        ),
      ],
      csv: [columns, ...rows],
    };
  }
}

/**
 * Remove what is being deleted (a plan, WBS, timeline, activity network or product view) from
 * the project's reports, inside the transaction of the delete.
 */
export async function removeFromReports(
  tx: StorageAdapter,
  actorId: string,
  projectId: string,
  source: ReportSource,
): Promise<void> {
  for (const stored of await tx.query("reportDefinition", { projectId })) {
    const def = normalizeReport(stored);
    const elements = def.elements.filter((e) => !showsSource(e, source));
    if (elements.length < def.elements.length)
      await tx.save("reportDefinition", {
        ...def,
        elements,
        updatedAt: nowIso(),
        updatedBy: actorId,
      });
  }
}

/** A caption with its variables filled in, on one line. */
const captionText = (text: string, variables: Record<string, string>): string =>
  fillVariables(text, variables).replace(/\s+/g, " ").trim();

const note = (text: string): Block => ({ type: "note", text });

/** WBS codes in order: "1.2" before "1.10". */
function compareCodes(a: string, b: string): number {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? -1) - (y[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}
const cell = (text: string): TableCell => ({ text });

/** A table, or a note when it has no rows. */
function table(columns: (string | TableColumn)[], rows: TableCell[][], empty: string): Block {
  return rows.length === 0
    ? note(empty)
    : {
        type: "table",
        columns: columns.map((c) => (typeof c === "string" ? { title: c } : c)),
        rows,
      };
}

/** Does the item overlap the days from `start` to `end` (inclusive)? */
function inPeriod(item: BaselineItem, start: string | null, end: string | null): boolean {
  if (start && compareIso(taskFinish(item), start) < 0) return false;
  if (end && compareIso(item.start, addCalendarUnits(end, 1, "days")) >= 0) return false;
  return true;
}

/** Depth-first: parents before children, siblings in the plan's order, then by date and name. */
function inHierarchy(
  items: BaselineItem[],
  orderOf: (itemId: string) => number,
): { item: BaselineItem; depth: number }[] {
  const ids = new Set(items.map((i) => i.itemId));
  const children = new Map<string | null, BaselineItem[]>();
  for (const i of items) {
    const parent = i.parentId && ids.has(i.parentId) ? i.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), i]);
  }
  const compare = (a: BaselineItem, b: BaselineItem) => {
    const [oa, ob] = [orderOf(a.itemId), orderOf(b.itemId)];
    return oa !== ob
      ? oa - ob
      : compareIso(a.start, b.start) ||
          a.name.localeCompare(b.name) ||
          (a.itemId < b.itemId ? -1 : 1);
  };
  const out: { item: BaselineItem; depth: number }[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const c of (children.get(parent) ?? []).sort(compare)) {
      out.push({ item: c, depth });
      visit(c.itemId, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

/** With a byte order mark, so spreadsheets read it as UTF-8. */
function renderCsv(rows: (string | number)[][]): string {
  const csvCell = (value: string | number) => {
    const s = String(value);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${rows.map((r) => `${r.map(csvCell).join(",")}\r\n`).join("")}`;
}

/** "Priya Nair" → "PN", "admin" → "A" (as the client's avatars). */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const ends = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return ends.map((w) => [...w][0]!.toUpperCase()).join("");
}
