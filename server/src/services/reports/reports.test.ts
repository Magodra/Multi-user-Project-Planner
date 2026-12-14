/**
 * Reports on both backends: every kind of element in HTML and PDF, lists as
 * CSV, old definitions, deleted content and access.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type ReportDefinition,
  type ReportElement,
  createReportInput,
  updateReportInput,
} from "@planning/shared";
import { ConflictError, ForbiddenError, ValidationError } from "../../domain/errors.js";
import type { StorageAdapter } from "../../storage/StorageAdapter.js";
import { serviceBackends } from "../../testing/backends.js";
import { type Fixture, createFixture } from "../../testing/fixture.js";
import { newMeta } from "../support.js";

const NOW = "2026-12-31T12:00:00.000Z";

/** The start of a JPEG file: enough to read its size. */
const jpeg = (width: number, height: number, components = 3) => {
  const frame = Buffer.from([
    ...[0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 17, 8],
    ...[height >> 8, height & 255, width >> 8, width & 255, components, 0, 0, 0],
  ]);
  return `data:image/jpeg;base64,${frame.toString("base64")}`;
};

describe.each(serviceBackends)("Reports on $name", (backend) => {
  let storage: StorageAdapter;
  let cleanup: () => Promise<void>;
  let f: Fixture;

  beforeEach(async () => {
    ({ storage, cleanup } = await backend.create());
    f = await createFixture(storage);
  });
  afterEach(async () => cleanup());

  /** A report of elements given as the API takes them (defaults filled in). */
  const report = (...elements: object[]) =>
    f.services.reports.create(
      f.alice,
      f.project.id,
      createReportInput.parse({
        name: "Status & plans",
        elements: elements.map((e, i) => ({ id: `e${i}`, ...e })),
      }),
    );
  const run = async (
    def: ReportDefinition,
    format: "html" | "csv" | "pdf",
    extra: { elementId?: string; asOfBaselineId?: string } = {},
    ctx = f.alice,
  ) =>
    (await f.services.reports.run(ctx, def.id, { format, asOfBaselineId: null, ...extra }, NOW))
      .body;
  const csvRows = (body: string) => body.replace("\uFEFF", "").trimEnd().split("\r\n");
  const pdfText = (body: string) => Buffer.from(body, "base64").toString("latin1");

  it("starts empty, gets its content by editing, and refuses stale edits", async () => {
    const def = await report();
    expect(def).toMatchObject({ name: "Status & plans", elements: [], version: 1 });
    const edit = updateReportInput.parse({
      version: 1,
      name: "Weekly",
      elements: [{ id: "a", kind: "taskList" }],
    });
    const saved = await f.services.reports.update(f.alice, def.id, edit);
    expect(saved).toMatchObject({
      name: "Weekly",
      version: 2,
      elements: [{ id: "a", kind: "taskList", planId: null, title: "" }],
    });
    await expect(f.services.reports.update(f.alice, def.id, edit)).rejects.toThrow(ConflictError);
    const list = await f.services.reports.list(f.carol, f.project.id);
    expect(list.map((r) => r.name)).toEqual(["Weekly"]);
    await f.services.reports.delete(f.alice, def.id);
    const log = await f.services.audit.list(f.admin, f.project.id, def.id);
    expect(log.map((e) => e.action)).toEqual(["create", "update", "delete"]);
  });

  it("refuses two elements with the same id", () => {
    const elements = [
      { id: "a", kind: "taskList" },
      { id: "a", kind: "productList" },
    ];
    expect(createReportInput.safeParse({ name: "R", elements }).success).toBe(false);
  });

  it("shows every kind of element in HTML and PDF, the same each time", async () => {
    const phase = await f.task("Phase <1>");
    const step = await f.task("Step", { parentId: phase.id });
    await f.task("Handover", { duration: 0 });
    const wbs = await f.services.wbs.createWBSProject(f.admin, f.project.id, {
      name: "House",
      description: "",
      projectNumber: 1,
    });
    const add = (title: string, isWorkPackage: boolean, parentId: string | null) =>
      f.services.wbs.createElement(f.admin, wbs.id, {
        wbsProjectId: wbs.id,
        title,
        isWorkPackage,
        parentId,
      });
    const ground = await add("Ground works", false, null);
    await add("Dig", true, ground.id);
    const timeline = await f.services.timelines.create(f.alice, f.project.id, {
      name: "Roadmap",
      start: "2026-01-01T00:00:00.000Z",
      end: "2026-03-01T00:00:00.000Z",
      scale: "months",
      rows: [{ id: "r1", name: "Main row" }],
    });
    await f.services.timelines.update(f.alice, timeline.id, {
      version: timeline.version,
      entries: (["on", "above", "below"] as const).map((placement) => ({
        id: placement,
        rowId: "r1",
        itemId: step.id,
        planId: f.planA.id,
        placement,
        line: 0,
        ...(placement === "on" ? {} : { calloutX: 0, calloutY: placement === "above" ? -20 : 20 }),
      })),
    });
    await f.services.products.create(f.alice, f.project.id, {
      title: "Manual",
      productType: "DOCUMENT",
    });
    const view = await f.services.products.createView(f.alice, f.project.id, {
      name: "Drawings",
      filter: { productTypes: ["DRAWING"], sources: [] },
    });

    const def = await report(
      { kind: "metric", metric: "statistics" },
      { kind: "metric", metric: "wbsSize" },
      { kind: "metric", metric: "taskSize", range: "month" },
      { kind: "metric", metric: "productSize" },
      { kind: "plan", planId: f.planA.id },
      { kind: "wbsList", wbsProjectId: wbs.id },
      { kind: "timeline", timelineId: timeline.id },
      { kind: "taskList", title: "Everything" },
      { kind: "productList" },
      { kind: "productList", viewId: view.id },
    );
    const html = await run(def, "html");
    expect([...html.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1])).toEqual([
      "Project statistics",
      "WBS size",
      "Task size",
      "Product size",
      "Plan: Contract",
      "WBS list: House",
      "Timeline: Roadmap",
      "Everything",
      "Product list",
      "Products: Drawings",
    ]);
    expect(html).toContain("<h1>Status &amp; plans</h1>");
    expect(html).toContain("Phase &lt;1&gt;");
    expect(html).not.toContain("<1>");
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
    expect(html.match(/<svg /g)).toHaveLength(5);
    expect(html).toContain("Main row");
    expect(html).toContain('<p class="note">No products.</p>');
    expect(await run(def, "html")).toBe(html);

    const pdf = await run(def, "pdf");
    expect(await run(def, "pdf")).toBe(pdf);
    const text = pdfText(pdf);
    expect(text.slice(0, 8)).toBe("%PDF-1.4");
    for (const part of [
      "(Status & plans)",
      "(Ground works)",
      "(Main row)",
      "(Manual)",
      "(Handover)",
    ])
      expect(text).toContain(part);
    expect(text).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("exports lists as CSV: a report with only a list, or one list of a report", async () => {
    const phase = await f.task("Phase");
    await f.task('Step, "two"', { parentId: phase.id });
    await f.task("Other", { planId: f.planB.id });
    const list = await report({ kind: "taskList" });
    expect(csvRows(await run(list, "csv", {}, f.admin))).toEqual([
      "Plan,ID,Task,Level,Kind,Start,End,Duration,Unit",
      "Contract,1,Phase,1,Activity,2026-01-05,2026-01-09,5,days",
      'Contract,2,"Step, ""two""",2,Task,2026-01-05,2026-01-09,5,days',
      "Internal,1,Other,1,Task,2026-01-05,2026-01-09,5,days",
    ]);

    const mixed = await report(
      { kind: "plan", planId: f.planA.id },
      { kind: "taskList", planId: f.planA.id, kinds: ["task"], nameContains: "STEP" },
    );
    await expect(run(mixed, "csv")).rejects.toThrow(ValidationError);
    await expect(run(mixed, "csv", { elementId: "e0" })).rejects.toThrow(ValidationError);
    await expect(run(mixed, "csv", { elementId: "gone" })).rejects.toThrow(ValidationError);
    expect(csvRows(await run(mixed, "csv", { elementId: "e1" }))).toHaveLength(2);
  });

  it("limits tasks to a period, whole days included", async () => {
    await f.task("January", { start: "2026-01-05T00:00:00.000Z" });
    await f.task("February", { start: "2026-02-02T00:00:00.000Z" });
    const names = async (rangeStart: string | null, rangeEnd: string | null) =>
      csvRows(await run(await report({ kind: "taskList", rangeStart, rangeEnd }), "csv"))
        .slice(1)
        .map((r) => r.split(",")[2]);
    expect(await names("2026-01-10T00:00:00.000Z", null)).toEqual(["February"]);
    expect(await names("2026-01-09T00:00:00.000Z", "2026-02-01T00:00:00.000Z")).toEqual([
      "January",
    ]);
    expect(await names(null, "2026-02-02T00:00:00.000Z")).toEqual(["January", "February"]);
  });

  it("compares with baselines, and runs as of one", async () => {
    const task = await f.task("Design");
    const baseline = await f.services.baselines.create(f.alice, {
      planId: f.planA.id,
      name: "Bid",
      kind: "SNAPSHOT",
      fromBaselineId: null,
      lock: true,
    });
    await f.services.items.update(f.alice, task.id, { version: task.version, duration: 6 });
    const def = await report({
      kind: "taskList",
      planId: f.planA.id,
      baselineIds: [baseline.id],
    });
    const [header, row] = csvRows(await run(def, "csv"));
    expect(header).toContain("Bid end,Bid variance (days)");
    expect(row).toBe("Contract,1,Design,1,Task,2026-01-05,2026-01-12,6,days,2026-01-09,3");
    expect(csvRows(await run(def, "csv", { asOfBaselineId: baseline.id }))[1]).toContain(
      "2026-01-09,5,days",
    );
    const other = await report({ kind: "taskList", planId: f.planB.id });
    await expect(run(other, "csv", { asOfBaselineId: baseline.id })).rejects.toThrow(
      ValidationError,
    );
  });

  it("lists products with a row per configuration, or one per product", async () => {
    const task = await f.task("Write");
    const product = await f.services.products.create(f.alice, f.project.id, {
      title: "Manual",
      productType: "DOCUMENT",
      configurations: [{ identifier: "Rev A" }, { identifier: "Rev B" }],
      progress: 40,
    });
    await f.services.products.addLink(f.alice, product.id, {
      direction: "OUTPUT",
      configurationId: product.configurations[0]!.id,
      taskId: task.id,
    });
    expect(csvRows(await run(await report({ kind: "productList" }), "csv"))).toEqual([
      "Product,Type,Source,Progress,Configuration,Created,Output of,Input to",
      "Manual,Document,Project,40%,Rev A,2026-01-09,Contract #1 Write,",
      "Manual,Document,Project,40%,Rev B,,,",
    ]);
    expect(
      csvRows(await run(await report({ kind: "productList", configurations: false }), "csv")),
    ).toEqual(["Product,Type,Source,Progress,Description", "Manual,Document,Project,40%,"]);
  });

  it("splits long plans and lists over PDF pages, with Western letters and no others", async () => {
    for (let i = 0; i < 70; i++) await f.task(`Grøft ${i} Ж – ferdig`);
    const def = await report({ kind: "plan", planId: f.planA.id }, { kind: "taskList" });
    const text = pdfText(await run(def, "pdf"));
    const pages = Number(/\/Count (\d+)/.exec(text)![1]);
    expect(pages).toBeGreaterThanOrEqual(4);
    expect(text).toContain("(Grøft 69 ? \x96 ferdig)");
    // The column titles are repeated on every page: of the figure and of the table.
    expect(text.match(/\(Task\) Tj/g)!.length).toBeGreaterThanOrEqual(pages);
  }, 30_000);

  it("reads reports stored before elements existed", async () => {
    await f.task("Design");
    const stored = {
      ...newMeta(f.admin),
      projectId: f.project.id,
      name: "Old",
      planIds: [f.planA.id],
      timelineIds: ["t1"],
      baselineIds: ["b1"],
      rangeStart: null,
      rangeEnd: null,
      granularity: "days",
      filter: { nameContains: "des" },
    };
    await storage.save("reportDefinition", stored as unknown as ReportDefinition);
    const def = await f.services.reports.get(f.alice, stored.id);
    expect(def).not.toHaveProperty("planIds");
    expect(def.elements).toMatchObject([
      { kind: "taskList", planId: f.planA.id, baselineIds: ["b1"], nameContains: "des" },
      { kind: "timeline", timelineId: "t1" },
    ] satisfies Partial<ReportElement>[]);
    const html = await run(def, "html");
    expect(html).toContain("Design");
    expect(html).toContain("This timeline does not exist.");
    const saved = await f.services.reports.update(f.alice, def.id, def);
    expect(await storage.get("reportDefinition", def.id)).toEqual(saved);
    expect(saved).not.toHaveProperty("planIds");
  });

  it("drops deleted content, and shows nothing of other projects", async () => {
    const wbs = await f.services.wbs.createWBSProject(f.admin, f.project.id, {
      name: "House",
      description: "",
      projectNumber: 1,
    });
    const timeline = await f.services.timelines.create(f.admin, f.project.id, {
      name: "Roadmap",
      start: "2026-01-01T00:00:00.000Z",
      end: "2026-03-01T00:00:00.000Z",
      scale: "months",
      rows: [],
    });
    const view = await f.services.products.createView(f.alice, f.project.id, {
      name: "Drawings",
      filter: { productTypes: [], sources: [] },
    });
    const sources = [
      { kind: "wbsGraph", wbsProjectId: wbs.id },
      { kind: "timeline", timelineId: timeline.id },
      { kind: "productList", viewId: view.id },
      { kind: "plan", planId: f.planA.id },
    ];

    // The same elements in another project show none of it.
    const other = await f.services.projects.create(f.admin, {
      name: "Other",
      projectType: "",
      description: "",
      parentProjectId: null,
    });
    const foreign = await f.services.reports.create(
      f.admin,
      other.id,
      createReportInput.parse({
        name: "Foreign",
        elements: sources.map((e, i) => ({ id: `e${i}`, ...e })),
      }),
    );
    const html = await run(foreign, "html", {}, f.admin);
    expect(html.match(/does not exist/g)).toHaveLength(4);
    expect(html).not.toMatch(/House|Roadmap|Drawings|Contract/);

    const def = await report(...sources, { kind: "taskList" });
    await f.services.wbs.deleteWBSProject(f.admin, wbs.id);
    await f.services.timelines.delete(f.admin, timeline.id);
    await f.services.products.deleteView(f.alice, view.id);
    await f.services.plans.delete(f.admin, f.planA.id, f.planA.version);
    const left = await f.services.reports.get(f.admin, def.id);
    expect(left.elements.map((e) => e.kind)).toEqual(["taskList"]);
  });

  it("sets up the pages of the PDF: sizes, headers and footers, index and numbers", async () => {
    const areas = (left: string, center = "", right = "") => ({ left, center, right });
    const def = await report(
      { kind: "pageBreak", size: "A5", orientation: "portrait" },
      { kind: "heading", title: "Front" },
      { kind: "pageBreak", size: "A4" },
      { kind: "index", levels: 2 },
      {
        kind: "headerFooter",
        header: areas("$project $span", "and $cost", "$date"),
        footer: areas("$user", "", "Page $page of $pages"),
      },
      { kind: "pageBreak", orientation: "landscape" },
      { kind: "heading", title: "Status $date" },
      { kind: "taskList", title: "All tasks" },
      { kind: "heading", title: "Detail", level: 3 },
    );
    const text = pdfText(await run(def, "pdf"));
    expect(
      [...text.matchAll(/\/MediaBox \[0 0 (\d+) (\d+)\]/g)].map((m) => `${m[1]}x${m[2]}`),
    ).toEqual(["420x595", "595x842", "842x595"]);
    // No header or footer on the first page, which comes before the element.
    expect(text).not.toContain("(Page 1 of 3)");
    expect(text).toContain("(Page 2 of 3)");
    expect(text).toContain("(Page 3 of 3)");
    expect(text.match(/\(2026-12-31\) Tj/g)).toHaveLength(2);
    expect(text).toContain(`(${f.project.name} and $cost)`);
    expect(text).toContain(`(${f.alice.user.displayName})`);
    // The index: three headings down to level 2, linked, with the numbers of their pages.
    const index = text.split("stream\n").find((c) => c.includes("(Index)"))!;
    expect(
      [...index.matchAll(/ 10 Tf .*?\((.*?)\) Tj/g)]
        .map((m) => m[1])
        .filter((t) => !t!.startsWith(". ")),
    ).toEqual(["Front", "1", "Status 2026-12-31", "3", "All tasks", "3"]);
    expect(text.match(/\/Subtype \/Link/g)).toHaveLength(3);

    const html = await run(def, "html");
    expect(html).toContain("First page: A5 portrait.");
    expect(html).toContain("New page: A4 landscape");
    expect(html).toContain("Page # of #");
    for (const [, id] of html.matchAll(/href="#(.*?)"/g)) expect(html).toContain(`id="${id}"`);
    expect(html).toContain("<h2>Status 2026-12-31</h2>");
    expect(html).toContain("<h3>All tasks</h3>");
    expect(html).toContain("<h4>Detail</h4>");
  });

  it("asks for a plan, WBS, timeline or activity network when none is chosen", async () => {
    const kinds = ["plan", "wbsGraph", "timeline", "activityNetwork"];
    const html = await run(await report(...kinds.map((kind) => ({ kind }))), "html");
    expect(html.match(/has been chosen\./g)).toHaveLength(4);
    expect([...html.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1])).toEqual([
      "Plan",
      "WBS",
      "Timeline",
      "Activity network",
    ]);
  });

  it("shows an activity network: linked elements after each other, the others below", async () => {
    const wbs = await f.services.wbs.createWBSProject(f.admin, f.project.id, {
      name: "House",
      description: "",
      projectNumber: 1,
    });
    const add = (title: string, isWorkPackage = true) =>
      f.services.wbs.createElement(f.admin, wbs.id, {
        wbsProjectId: wbs.id,
        title,
        isWorkPackage,
        parentId: null,
      });
    const [dig, pour, build] = [await add("Dig"), await add("Pour"), await add("Build")];
    await add("Paint");
    await add("Unused summary", false);
    const link = (fromElementId: string, toElementId: string, lagValue = 0) =>
      f.services.wbs.addDependency(f.admin, wbs.id, {
        fromElementId,
        toElementId,
        linkType: "FS",
        lagValue,
        lagUnit: "d",
      });
    await link(dig.id, pour.id, 2);
    await link(pour.id, build.id);
    // Over the column of Pour.
    await link(dig.id, build.id);
    for (const wbsProjectId of [wbs.id, null]) {
      const network = await f.services.activityNetwork.createNetwork(f.admin, f.project.id, {
        name: "Sequence",
        description: "Main work",
        wbsProjectId,
      });
      const def = await report({ kind: "activityNetwork", activityNetworkId: network.id });
      const html = await run(def, "html");
      expect(html).toContain("<h2>Activity network: Sequence</h2>");
      expect(html).toContain("Main work");
      expect(html).toContain("FS+2d");
      expect(html).not.toContain("Unused summary");
      expect(html).not.toMatch(/NaN|undefined|Infinity/);
      const at = (title: string) => {
        const m = new RegExp(`<text x="([\\d.]+)" y="([\\d.]+)"[^>]*>${title}<`).exec(html)!;
        return { x: Number(m[1]), y: Number(m[2]) };
      };
      expect(at("Dig").x).toBeLessThan(at("Pour").x);
      expect(at("Pour").x).toBeLessThan(at("Build").x);
      expect(at("Paint").y).toBeGreaterThan(Math.max(at("Dig").y, at("Pour").y, at("Build").y));
      expect(pdfText(await run(def, "pdf"))).toContain("(Pour) Tj");
      await f.services.activityNetwork.deleteNetwork(f.admin, network.id);
      expect((await f.services.reports.get(f.alice, def.id)).elements).toEqual([]);
    }
    // Deleting a WBS deletes its networks, also in reports.
    const network = await f.services.activityNetwork.createNetwork(f.admin, f.project.id, {
      name: "Sequence",
      description: "",
      wbsProjectId: wbs.id,
    });
    const def = await report({ kind: "activityNetwork", activityNetworkId: network.id });
    await f.services.wbs.deleteWBSProject(f.admin, wbs.id);
    expect((await f.services.reports.get(f.alice, def.id)).elements).toEqual([]);
  });

  it("draws a WBS, with dependencies and a caption if wanted, and lists it as CSV", async () => {
    const wbs = await f.services.wbs.createWBSProject(f.admin, f.project.id, {
      name: "House",
      description: "",
      projectNumber: 7,
    });
    const add = (title: string, isWorkPackage = true, parentId: string | null = null) =>
      f.services.wbs.createElement(f.admin, wbs.id, {
        wbsProjectId: wbs.id,
        title,
        isWorkPackage,
        parentId,
      });
    const ground = await add("Ground", false);
    const dig = await add("Dig", true, ground.id);
    const pour = await add("Pour", true, ground.id);
    const roof = await add("Roof");
    for (const [fromElementId, toElementId] of [
      [dig.id, pour.id],
      [pour.id, roof.id],
    ] as const)
      await f.services.wbs.addDependency(f.admin, wbs.id, {
        fromElementId,
        toElementId,
        linkType: "FS",
      });
    const graph = { kind: "wbsGraph", wbsProjectId: wbs.id };
    const plain = await run(await report(graph), "html");
    expect(plain).toContain("<h2>WBS: House</h2>");
    expect(plain).not.toContain("stroke-dasharray");
    expect(plain).not.toContain("<figcaption>");
    const at = (title: string) => {
      const m = new RegExp(`<text x="([\\d.]+)" y="([\\d.]+)"[^>]*>${title}<`).exec(plain)!;
      return { x: Number(m[1]), y: Number(m[2]) };
    };
    // The top level in a row below the WBS, the rest in indented columns.
    expect(at("House").y).toBeLessThan(at("Ground").y);
    expect(at("Roof").y).toBe(at("Ground").y);
    expect(at("Roof").x).toBeGreaterThan(at("Ground").x);
    expect(at("Dig").x).toBeGreaterThan(at("Ground").x);
    expect(at("Pour").y).toBeGreaterThan(at("Dig").y);

    const full = await report({
      ...graph,
      title: "Breakdown of $project",
      caption: "Work on $date",
      dependencies: true,
    });
    const html = await run(full, "html");
    expect(html).toContain(`<h2>Breakdown of ${f.project.name}</h2>`);
    expect(html.match(/stroke-dasharray/g)).toHaveLength(2);
    expect(html).toContain("<figcaption>Work on 2026-12-31</figcaption></figure>");
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
    expect(pdfText(await run(full, "pdf"))).toContain("(Work on 2026-12-31) Tj");

    const list = { kind: "wbsList", wbsProjectId: wbs.id };
    const rows = [
      "Code,Title,Type,Description",
      "1,Ground,Summary,",
      "1.1,Dig,Work package,",
      "1.2,Pour,Work package,",
      "2,Roof,Work package,",
    ];
    expect(csvRows(await run(await report(list), "csv"))).toEqual(rows);
    // Another WBS, not the master: work packages also have their master code.
    const other = await f.services.wbs.createWBSProject(f.admin, f.project.id, {
      name: "Teams",
      description: "",
      projectNumber: 8,
    });
    const teams = { kind: "wbsList", wbsProjectId: other.id };
    expect(csvRows(await run(await report(teams), "csv")).slice(1)).toEqual([
      "1 (1.1),Dig,Work package,",
      "2 (1.2),Pour,Work package,",
      "3 (2),Roof,Work package,",
    ]);
    // The list was called "wbs" before there was a graph.
    const stored = {
      ...newMeta(f.alice),
      projectId: f.project.id,
      name: "Old",
      elements: [{ id: "w", title: "", kind: "wbs", wbsProjectId: wbs.id }],
    };
    await storage.save("reportDefinition", stored as unknown as ReportDefinition);
    expect((await f.services.reports.get(f.alice, stored.id)).elements).toMatchObject([list]);
  });

  it("shows a table for each work package, in the order and with the codes of a WBS", async () => {
    const wbs = await f.services.wbs.createWBSProject(f.admin, f.project.id, {
      name: "House",
      description: "",
      projectNumber: 7,
    });
    const add = (title: string, isWorkPackage = true, parentId: string | null = null) =>
      f.services.wbs.createElement(f.admin, wbs.id, {
        wbsProjectId: wbs.id,
        title,
        isWorkPackage,
        parentId,
        description: title === "Dig" ? "Trench by hand" : "",
      });
    const ground = await add("Ground", false);
    await add("Roof");
    const dig = await add("Dig", true, ground.id);
    const pour = await add("Pour", true, ground.id);
    await f.services.wbs.addDependency(f.admin, wbs.id, {
      fromElementId: dig.id,
      toElementId: pour.id,
      linkType: "SS",
      lagValue: 2,
      lagUnit: "d",
    });
    await f.services.wbs.updateElement(f.admin, dig.id, {
      version: dig.version,
      progress: 40,
      resourceIds: [f.alice.user.id],
    });
    const task = await f.task("Excavate");
    await f.services.items.linkTaskToWorkPackage(f.admin, task.id, dig.id);
    const concrete = await f.services.products.create(f.admin, f.project.id, {
      title: "Concrete",
      productType: "PART",
      configurations: [{ identifier: "C30" }],
    });
    const drawings = await f.services.products.create(f.admin, f.project.id, {
      title: "Drawings",
      productType: "DRAWING",
    });
    await f.services.products.addLink(f.admin, concrete.id, {
      direction: "OUTPUT",
      configurationId: concrete.configurations[0]!.id,
      wbsElementId: dig.id,
    });
    await f.services.products.addLink(f.admin, drawings.id, {
      direction: "INPUT",
      configurationId: null,
      wbsElementId: dig.id,
    });

    const def = await report({ kind: "workPackages", wbsProjectId: wbs.id });
    const html = await run(def, "html");
    expect(html).toContain("<h2>Work packages: House</h2>");
    // Work packages only, in WBS order: 1.1 Dig, 1.2 Pour, 2 Roof.
    const tables = html.split('<table class="record">').slice(1);
    expect(tables).toHaveLength(3);
    const values = (table: string) =>
      [...table.matchAll(/<div class="field">(.*?)<\/div><div class="([^"]*)">(.*?)<\/div>/gs)].map(
        (m) => `${m[1]}: ${m[3]}${m[2]?.includes("note") ? " (muted)" : ""}`,
      );
    expect(values(tables[0]!)).toEqual([
      "WBS code: 1.1",
      "Title: Dig",
      "Progress: 40%",
      "Description: Trench by hand",
      "Resources: alice",
      "Incoming dependencies: None (muted)",
      "Outgoing dependencies: 1.2 Pour (SS+2d)",
      `Connected tasks: ${f.planA.name} ${task.taskNumber}: Excavate (2026-01-05 – 2026-01-09)`,
      "Input products: Drawings",
      "Output products: Concrete (C30)",
    ]);
    expect(values(tables[1]!)).toContain("Incoming dependencies: 1.1 Dig (SS+2d)");
    expect(values(tables[2]!).slice(0, 2)).toEqual(["WBS code: 2", "Title: Roof"]);
    expect(values(tables[1]!)).toContain("Resources: None (muted)");
    // Rows of 3, 1, 1, 2, 1 and 2 fields share the width.
    expect(tables[0]!.match(/colspan="\d+"/g)).toEqual(
      [4, 4, 4, 12, 12, 6, 6, 12, 6, 6].map((n) => `colspan="${n}"`),
    );
    // A task in a plan the reader cannot read is only counted.
    const other = await f.services.plans.create(f.admin, f.project.id, {
      name: "Secret",
      planType: "x",
      description: "",
      ownerPartyId: null,
    });
    const hidden = await f.services.items.create(f.admin, {
      planId: other.id,
      parentId: null,
      name: "Hidden",
      start: task.start,
      duration: 1,
      granularity: "days",
      notes: "",
      ownership: "INTERNAL",
    });
    await f.services.items.linkTaskToWorkPackage(f.admin, hidden.id, dig.id);
    expect(await run(def, "html")).toContain("1 more task in plans you cannot read");

    const pdf = pdfText(await run(def, "pdf"));
    for (const text of [
      "WBS code",
      "Incoming dependencies",
      "Output products",
      "Concrete \\(C30\\)",
    ])
      expect(pdf).toContain(`(${text}) Tj`);
    // No WBS chosen yet.
    expect(await run(await report({ kind: "workPackages" }), "html")).toContain(
      "No WBS has been chosen.",
    );
  });

  it("lists the members with their roles, also as CSV", async () => {
    const def = await report({ kind: "memberList" });
    const rows = csvRows(await run(def, "csv"));
    expect(rows).toEqual([
      "Name,Role,Plan,Email,Phone",
      "Admin,ADMIN,All plans,,",
      // Alice has no access to Bob's plan.
      "Admin,PLAN_OWNER,Another plan,,",
      "Admin,PLAN_OWNER,Contract,,",
      "alice,PLAN_OWNER,Contract,,",
      "bob,PLAN_OWNER,Another plan,,",
      "carol,VIEWER,All plans,,",
    ]);
    expect(await run(def, "html")).toContain("<h2>Member list</h2>");
  });

  it("draws an organization as a chart, with pictures, departments and reporting lines", async () => {
    const o = f.services.organizations;
    const org = await o.create(f.alice, f.project.id, {
      name: "Team",
      description: "Who does what",
    });
    const eng = await o.createDepartment(f.alice, f.project.id, {
      name: "Engineering",
      color: "#15803d",
      style: "filled",
    });
    // Alice has a picture.
    const alice = (await storage.get("user", f.alice.user.id))!;
    await f.services.users.update(f.admin, alice.id, {
      version: alice.version,
      picture: jpeg(160, 160),
    });
    const pm = await o.createPosition(f.alice, org.id, {
      title: "Project manager",
      userId: f.alice.user.id,
    });
    const qa = await o.createPosition(f.alice, org.id, { title: "Quality", parentId: pm.id });
    await o.createPosition(f.alice, org.id, {
      title: "Secretary",
      parentId: pm.id,
      assistant: true,
      userId: f.carol.user.id,
    });
    const lead = await o.createPosition(f.alice, org.id, {
      title: "Lead",
      parentId: pm.id,
      departmentId: eng.id,
      userId: f.bob.user.id,
    });
    await o.createPosition(f.alice, org.id, {
      title: "Developer",
      parentId: lead.id,
      reportsTo: [{ managerId: qa.id, level: 2 }],
    });
    const def = await report({ kind: "orgChart", organizationId: org.id, caption: "As of $date" });
    const html = await run(def, "html");
    expect(html).toContain("<h2>Organization: Team</h2>");
    expect(html).toContain("Who does what");
    for (const text of ["Project manager", "alice", "Vacant", "Secretary", "Engineering"])
      expect(html).toContain(`>${text}</text>`);
    expect(html).toContain('href="data:image/jpeg;base64,');
    expect(html).toContain('clip-path="url(#clip-');
    // Lead is filled in its department's colour; the 2nd reporting line is dashed, in the legend.
    expect(html).toContain('fill="#15803d"');
    expect(html).toContain('stroke-dasharray="3 2"');
    expect(html).toContain(">2nd reporting</text>");
    expect(html).toContain("As of 2026-");
    const pdf = pdfText(await run(def, "pdf"));
    expect(pdf).toContain("(Project manager) Tj");
    expect(pdf).toContain("/Subtype /Image");
    expect(pdf).toMatch(/W n [\d.]+ 0 0 [\d.]+ [\d.]+ [\d.]+ cm \/Im1 Do/);
    expect(await run(await report({ kind: "orgChart" }), "html")).toContain(
      "No organization has been chosen.",
    );
  });

  it("lists an organization's positions, also as CSV", async () => {
    const o = f.services.organizations;
    const org = await o.create(f.alice, f.project.id, { name: "Team" });
    const pm = await o.createPosition(f.alice, org.id, {
      title: "Project manager",
      userId: f.alice.user.id,
    });
    const qa = await o.createPosition(f.alice, org.id, { title: "Quality", parentId: pm.id });
    await o.createPosition(f.alice, org.id, {
      title: "Developer",
      parentId: pm.id,
      userId: f.bob.user.id,
      reportsTo: [{ managerId: qa.id, level: 3 }],
    });
    await o.createPosition(f.alice, org.id, {
      title: "Secretary",
      parentId: pm.id,
      assistant: true,
    });
    const def = await report({ kind: "orgList", organizationId: org.id });
    expect(csvRows(await run(def, "csv"))).toEqual([
      "Position,Name,Department,Reports to,2nd reporting,3rd reporting,Email,Phone",
      "Project manager,alice,,,,,,",
      "Quality,Vacant,,Project manager (alice),,,,",
      "Developer,bob,,Project manager (alice),,Quality,,",
      "Secretary (assistant),Vacant,,Project manager (alice),,,,",
    ]);
    expect(await run(def, "html")).toContain("<h2>Organization list: Team</h2>");
  });

  it("draws the done part of a bar darker", async () => {
    const task = await f.task("Half done", { duration: 10 });
    const def = await report({ kind: "plan", planId: f.planA.id });
    // The task colour #537cfa with 25% black.
    expect(await run(def, "html")).not.toContain("#3e5dbc");
    await f.services.items.setProgress(f.alice, task.id, 50);
    expect(await run(def, "html")).toContain("#3e5dbc");
  });

  it("shades the non-working days of a plan drawn in days", async () => {
    await f.task("Two weeks", { duration: 10 });
    const def = await report({ kind: "plan", planId: f.planA.id });
    const shaded = async () => (await run(def, "html")).match(/fill="#eff1f5"/g)?.length ?? 0;
    const weekends = await shaded();
    expect(weekends).toBeGreaterThanOrEqual(2);
    await f.services.plans.update(f.alice, f.planA.id, {
      version: f.planA.version,
      workingDays: [0, 1, 2, 3, 4, 5, 6],
    });
    expect(await shaded()).toBe(0);
  });

  it("shows a plan as its Gantt panel does", async () => {
    const phase = await f.task("Phase", { start: "2026-12-01T00:00:00.000Z" });
    const at = (start: string, extra = {}) => ({
      parentId: phase.id,
      start: `${start}T00:00:00.000Z`,
      ...extra,
    });
    await f.task("Design", at("2026-12-07", { duration: 10 }));
    const build = await f.task("Build", at("2026-12-14", { ownership: "EXTERNAL", duration: 10 }));
    const done = await f.task("Done", at("2027-01-11", { duration: 0 }));
    await f.services.items.setPredecessors(f.alice, build.id, { predecessors: "2" });
    await f.services.items.setPredecessors(f.alice, done.id, { predecessors: "3FS+2d" });
    await f.services.items.addReference(f.admin, {
      planId: f.planB.id,
      itemId: build.id,
      linkType: "AGREEMENT",
    });
    const html = await run(await report({ kind: "plan", planId: f.planA.id }), "html");
    const texts = [...html.matchAll(/<text [^>]*>(.*?)<\/text>/g)].map((m) => m[1]);
    expect(texts).toEqual(
      expect.arrayContaining(["Predecessors", "Duration", "10 days", "Progress", "0%"]),
    );
    // A calendar in two rows.
    expect(texts).toEqual(expect.arrayContaining(["December 2026", "W51", "W53", "W1"]));
    // Names in the columns and on the bars; a milestone has no bar.
    for (const [name, count] of [
      ["Phase", 2],
      ["Design", 2],
      ["Build", 2],
      ["Done", 1],
    ] as const)
      expect(texts.filter((t) => t === name)).toHaveLength(count);
    expect(texts).toContain("3FS+2d");
    for (const color of ["#537cfa", "#20b56d", "#d071ef"]) expect(html).toContain(color);
    // Build starts before Design ends: its link is red, the other one is not. Arrows have 3 points.
    const arrows = [...html.matchAll(/<polygon points="([^"]*)" fill="(#\w+)"/g)].filter(
      (m) => m[1]!.split(" ").length === 3,
    );
    expect(arrows.map((m) => m[2]).filter((c) => c === "#b42318")).toHaveLength(1);
    // External: a dashed outline. Today (the day of the run) is a red line.
    expect(html.match(/stroke-dasharray/g)).toHaveLength(1);
    expect(html.match(/stroke="#b42318"/g)).toHaveLength(2);

    // A proposal is a second dashed outline, in the plan using the task too, where it is grey.
    await f.services.items.update(f.alice, build.id, {
      version: (await f.services.items.get(f.alice, build.id)).version,
      start: "2026-12-21T00:00:00.000Z",
    });
    const proposed = await run(await report({ kind: "plan", planId: f.planA.id }), "html");
    expect(proposed.match(/stroke-dasharray/g)).toHaveLength(2);
    const other = await run(await report({ kind: "plan", planId: f.planB.id }), "html", {}, f.bob);
    expect(other).toContain("Build (from Contract)");
    expect(other).toContain('fill="#98a2b3"');
  });

  it("sets the page format with the header and footer, for the whole page it is on", async () => {
    const task = await f.task("Design");
    const def = await report(
      { kind: "plan", planId: task.planId },
      {
        kind: "headerFooter",
        size: "A3",
        orientation: "portrait",
        header: { left: "Top one" },
        footer: { left: "Bottom one" },
      },
      { kind: "pageBreak" },
      { kind: "text", text: "Second page" },
      { kind: "pageBreak" },
      { kind: "headerFooter", size: "A5", footer: { left: "Bottom two" } },
      { kind: "text", text: "Third page" },
    );
    const text = pdfText(await run(def, "pdf"));
    expect([...text.matchAll(/\/MediaBox \[0 0 (\d+ \d+)\]/g)].map((m) => m[1])).toEqual([
      "842 1191",
      "842 1191",
      "420 595",
    ]);
    const html = await run(def, "html");
    expect(html).toContain("First page: A3 portrait.");
    // The figure before the element is as wide as its page too.
    expect(html).toContain('viewBox="0 0 770 ');
    // Each header is shown where it starts, its footer after the last page it counts for.
    const order = ["Top one", "Second page", "Bottom one", "A5 portrait", "Third page"];
    const at = [...order, "Bottom two"].map((s) => html.indexOf(s));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(html.match(/<table class="areas">/g)).toHaveLength(3);
  });

  it("shows the standard footer last in the preview", async () => {
    const html = await run(await report({ kind: "text", text: "Hello" }), "html");
    expect(html).toMatch(/Hello[^]*Status &amp; plans<\/td>[^]*Page # of #<\/td>/);
    expect(html).not.toContain("<th>Header</th>");
  });

  it("starts page numbers at 2 without a front page", async () => {
    const def = await report({ kind: "text", text: "Hello" }, { kind: "noFrontPage" });
    expect(pdfText(await run(def, "pdf"))).toContain("(Page 2 of 2)");
    expect(pdfText(await run(await report({ kind: "text", text: "Hello" }), "pdf"))).toContain(
      "(Page 1 of 1)",
    );
  });

  it("exports a list as CSV whatever sets up its pages", async () => {
    await f.task("Design");
    const def = await report(
      { kind: "headerFooter" },
      { kind: "index" },
      { kind: "pageBreak" },
      { kind: "taskList" },
    );
    expect(csvRows(await run(def, "csv"))).toHaveLength(2);
  });

  it("shows the user's texts and pictures", async () => {
    const def = await report(
      { kind: "text", text: "For <b>$project</b>\n\nPage $page" },
      { kind: "picture", image: jpeg(400, 200), title: "Site", width: 50, align: "right" },
      { kind: "picture", image: jpeg(10, 4000, 1) },
      { kind: "picture", image: jpeg(10, 10, 4) },
      { kind: "picture" },
    );
    const html = await run(def, "html");
    expect(html).toContain(`For &lt;b&gt;${f.project.name}&lt;/b&gt;\n\nPage $page</p>`);
    expect(html).toContain(`src="${jpeg(400, 200)}" alt="Site"`);
    expect(html).toContain("This picture cannot be shown.");
    expect(html).toContain("No picture has been chosen.");

    const text = pdfText(await run(def, "pdf"));
    expect(text).toContain("/Width 400 /Height 200 /ColorSpace /DeviceRGB");
    expect(text).toContain("/Width 10 /Height 4000 /ColorSpace /DeviceGray");
    // Half the width of the page, at the right margin.
    expect(text).toMatch(/q 385 0 0 192\.5 421 [\d.]+ cm \/Im1 Do Q/);
    // The high one is scaled down to the page.
    expect(Number(/q [\d.]+ 0 0 ([\d.]+) .*\/Im2/.exec(text)![1])).toBeLessThan(523);
    // Every object is where the cross-reference table says, also after binary content.
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
    offsets.forEach((at, i) => expect(text.slice(at, at + 12)).toContain(`${i + 1} 0 obj`));
  });

  it("shows a picture's caption below it, also when the picture fills the page", async () => {
    const def = await report(
      {
        kind: "picture",
        image: jpeg(400, 200),
        width: 50,
        align: "right",
        caption: "The <site> of\n$project",
      },
      { kind: "picture", image: jpeg(10, 4000), caption: "Mast" },
    );
    const html = await run(def, "html");
    expect(html).toContain(
      `<figcaption>The &lt;site&gt; of ${f.project.name}</figcaption></figure>`,
    );
    const text = pdfText(await run(def, "pdf"));
    // Where each caption and the bottom of its picture are, from the bottom of the page.
    const bottom = (i: number) => Number(new RegExp(`([\\d.]+) cm /Im${i} Do`).exec(text)![1]);
    const baseline = (caption: string) =>
      Number(new RegExp(`([\\d.]+) Td \\(${caption}`).exec(text)![1]);
    expect(bottom(1) - baseline("The <site> of")).toBeCloseTo(13, 1);
    expect(bottom(2) - baseline("Mast")).toBeCloseTo(13, 1);
    expect(baseline("Mast")).toBeGreaterThan(36);
    // The high picture and its caption are on one page.
    expect(text.split("stream\n").find((c) => c.includes("/Im2 Do"))).toContain("(Mast)");
  });

  it("names the compared baselines in $baseline, or the one it runs as of", async () => {
    await f.task("Design");
    const baseline = await f.services.baselines.create(f.alice, {
      planId: f.planA.id,
      name: "Bid",
      kind: "SNAPSHOT",
      fromBaselineId: null,
      lock: true,
    });
    const text = { kind: "text", text: "Against: $baseline." };
    const html = async (baselineIds: string[], asOfBaselineId?: string) =>
      run(
        await report(text, { kind: "taskList", planId: f.planA.id, baselineIds }),
        "html",
        asOfBaselineId ? { asOfBaselineId } : {},
      );
    expect(await html([])).toContain("Against: .");
    expect(await html([baseline.id])).toContain("Against: Bid.");
    expect(await html([], baseline.id)).toContain("Against: Bid.");
  });

  it("is for members of the project only", async () => {
    const def = await report({ kind: "taskList" });
    await expect(run(def, "html", {}, f.outsider)).rejects.toThrow(ForbiddenError);
    await expect(f.services.reports.list(f.outsider, f.project.id)).rejects.toThrow(ForbiddenError);
  });
});
