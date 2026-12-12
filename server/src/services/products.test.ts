/**
 * Products on both backends: configuration identifiers, links of tasks and
 * WBS elements, the per-configuration overview (creation dates, the warning
 * for several producing tasks), cascades on delete, views and access rules.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Product, Task } from "@planning/shared";
import { ConflictError, ForbiddenError, RuleViolationError } from "../domain/errors.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import { serviceBackends } from "../testing/backends.js";
import { type Fixture, createFixture } from "../testing/fixture.js";

describe.each(serviceBackends)("Products on $name", (backend) => {
  let storage: StorageAdapter;
  let cleanup: () => Promise<void>;
  let f: Fixture;
  let report: Product;

  beforeEach(async () => {
    ({ storage, cleanup } = await backend.create());
    f = await createFixture(storage);
    report = await f.services.products.create(f.alice, f.project.id, {
      title: "Design report",
      productType: "DOCUMENT",
      configurations: [{ identifier: "Rev A" }, { identifier: "Rev B" }],
    });
  });
  afterEach(async () => cleanup());

  const rev = (identifier: string) =>
    report.configurations.find((c) => c.identifier === identifier)!.id;
  const output = (task: Task, configurationId: string | null = rev("Rev A")) =>
    f.services.products.addLink(f.alice, report.id, {
      direction: "OUTPUT",
      configurationId,
      taskId: task.id,
    });
  const overviewOf = async (productId = report.id) =>
    (await f.services.products.overview(f.admin, f.project.id)).find(
      (o) => o.product.id === productId,
    )!;

  it("creates products with the default source and lists them by title", async () => {
    expect(report).toMatchObject({ source: "Project", description: "", version: 1 });
    expect(report.configurations.map((c) => c.identifier)).toEqual(["Rev A", "Rev B"]);
    await f.services.products.create(f.alice, f.project.id, {
      title: "Antenna",
      productType: "PART",
      source: "GFI",
    });
    const list = await f.services.products.list(f.carol, f.project.id);
    expect(list.map((p) => [p.title, p.source])).toEqual([
      ["Antenna", "GFI"],
      ["Design report", "Project"],
    ]);
    const audit = await f.services.audit.list(f.admin, f.project.id, report.id);
    expect(audit.map((e) => e.action)).toEqual(["create"]);
  });

  it("lets editors of the project's plans change products, not viewers or outsiders", async () => {
    await expect(
      f.services.products.create(f.carol, f.project.id, { title: "X", productType: "PART" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(f.services.products.list(f.outsider, f.project.id)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(
      f.services.products.update(f.carol, report.id, { version: report.version, title: "Y" }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("dates a configuration by the end of the task producing it", async () => {
    const design = await f.task("Design", { duration: 5 }); // Mon 5 – Fri 9 Jan
    await output(design);
    const [revA, revB] = (await overviewOf()).configurations;
    expect(revA).toMatchObject({
      createdFrom: "2026-01-09T23:59:59.999Z",
      createdTo: "2026-01-09T23:59:59.999Z",
      multipleOutputTasks: false,
    });
    expect(revA!.outputs[0]!.target).toMatchObject({
      kind: "task",
      name: "Design",
      planName: "Contract",
      taskNumber: design.taskNumber,
    });
    expect(revB).toMatchObject({ createdFrom: null, outputs: [] });
  });

  it("warns when several tasks produce one configuration and spans their end dates", async () => {
    await output(await f.task("Draft", { duration: 2 }));
    await output(await f.task("Final", { duration: 10 }));
    const [revA] = (await overviewOf()).configurations;
    expect(revA).toMatchObject({
      createdFrom: "2026-01-06T23:59:59.999Z",
      createdTo: "2026-01-16T23:59:59.999Z",
      multipleOutputTasks: true,
    });
  });

  it("links WBS elements as inputs and outputs, shown with their codes", async () => {
    const wbs = await f.services.wbs.createWBSProject(
      f.project.id,
      { name: "Product", description: "", projectNumber: 1 },
      f.admin.user.id,
    );
    const wp = await f.services.wbs.createElement(
      wbs.id,
      { wbsProjectId: wbs.id, title: "Review", code: "3" },
      f.admin.user.id,
    );
    const link = await f.services.products.addLink(f.alice, report.id, {
      direction: "INPUT",
      configurationId: rev("Rev B"),
      wbsElementId: wp.id,
    });
    expect(await f.services.products.linksOfElement(f.carol, wp.id)).toEqual([link]);
    const revB = (await overviewOf()).configurations[1]!;
    expect(revB.inputs[0]!.target).toEqual({
      kind: "wbsElement",
      elementId: wp.id,
      title: "Review",
      isWorkPackage: true,
      codes: [{ wbsProjectId: wbs.id, wbsName: "Product", code: "3" }],
    });
    // Deleting the work package removes its links.
    const cascade = await f.services.wbs.deleteElement(wp.id, f.admin.user.id);
    expect(cascade.removedProductLinks).toBe(1);
    expect(await storage.query("productLink", { productId: report.id })).toEqual([]);
  });

  it("refuses duplicate links, unknown configurations and viewers", async () => {
    const design = await f.task("Design");
    await output(design);
    await expect(output(design)).rejects.toThrow(/already linked/);
    await expect(output(design, "nope")).rejects.toThrow(/no configuration/);
    await expect(
      f.services.products.addLink(f.carol, report.id, { direction: "INPUT", taskId: design.id }),
    ).rejects.toThrow(ForbiddenError);
    // Bob does not edit plan A, where the task is.
    await expect(
      f.services.products.addLink(f.bob, report.id, { direction: "INPUT", taskId: design.id }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("refuses tasks of another project tree", async () => {
    const other = await f.services.projects.create(f.admin, {
      name: "Other",
      projectType: "",
      description: "",
      parentProjectId: null,
    });
    const plan = await f.services.plans.create(f.admin, other.id, {
      name: "P",
      planType: "",
      description: "",
      ownerPartyId: null,
    });
    const task = await f.services.items.create(f.admin, {
      planId: plan.id,
      parentId: null,
      name: "Elsewhere",
      start: "2026-01-05T00:00:00.000Z",
      duration: 1,
      granularity: "days",
      notes: "",
      ownership: "INTERNAL",
    });
    await expect(
      f.services.products.addLink(f.admin, report.id, { direction: "INPUT", taskId: task.id }),
    ).rejects.toThrow(RuleViolationError);
  });

  it("changes a link and records task links in the task's audit log", async () => {
    const design = await f.task("Design");
    const link = await output(design);
    const changed = await f.services.products.updateLink(f.alice, link.id, {
      version: link.version,
      configurationId: rev("Rev B"),
    });
    expect(changed.configurationId).toBe(rev("Rev B"));
    expect(await f.services.products.linksOfTask(f.carol, design.id)).toEqual([changed]);
    await f.services.products.removeLink(f.alice, link.id);
    const history = await f.services.audit.taskHistory(f.alice, design.id);
    expect(
      history.entries.filter((e) => e.entityType === "productLink").map((e) => e.action),
    ).toEqual(["create", "update", "delete"]);
  });

  it("keeps links of a removed configuration as links to the product in general", async () => {
    const link = await output(await f.task("Design"));
    const updated = await f.services.products.update(f.alice, report.id, {
      version: report.version,
      source: "",
      configurations: [{ id: rev("Rev B"), identifier: "Rev B" }, { identifier: "Rev C" }],
    });
    expect(updated.source).toBe("Project");
    expect(updated.configurations.map((c) => c.identifier)).toEqual(["Rev B", "Rev C"]);
    expect(updated.configurations[0]!.id).toBe(rev("Rev B"));
    expect((await storage.get("productLink", link.id))?.configurationId).toBeNull();
    const lines = (await overviewOf()).configurations;
    expect(lines.map((l) => l.configuration?.identifier ?? null)).toEqual(["Rev B", "Rev C", null]);
    await expect(
      f.services.products.update(f.alice, report.id, { version: report.version, title: "Old" }),
    ).rejects.toThrow(ConflictError);
  });

  it("removes links with the product, the task and the plan", async () => {
    const a = await f.task("A");
    const b = await f.task("B");
    await output(a);
    await output(b);
    await f.services.items.delete(f.alice, a.id, a.version);
    expect(await storage.query("productLink", { productId: report.id })).toHaveLength(1);
    await f.services.plans.delete(f.admin, f.planA.id, f.planA.version);
    expect(await storage.query("productLink", { productId: report.id })).toHaveLength(0);
    const c = await f.task("C", { planId: f.planB.id });
    await f.services.products.addLink(f.bob, report.id, { direction: "INPUT", taskId: c.id });
    // Alice lost her role with plan A; Bob edits plan B.
    await f.services.products.delete(f.bob, report.id);
    expect(await storage.query("productLink", { taskId: c.id })).toEqual([]);
    expect(await storage.get("product", report.id)).toBeNull();
  });

  it("saves product views with their filters", async () => {
    const view = await f.services.products.createView(f.alice, f.project.id, {
      name: "GFI documents",
      filter: { productTypes: ["DOCUMENT"], sources: ["GFI"] },
    });
    expect(view).toMatchObject({ description: "", filter: { sources: ["GFI"] } });
    const renamed = await f.services.products.updateView(f.alice, view.id, {
      version: view.version,
      name: "GFI docs",
    });
    expect(renamed.filter.productTypes).toEqual(["DOCUMENT"]);
    expect((await f.services.products.listViews(f.carol, f.project.id)).map((v) => v.name)).toEqual(
      ["GFI docs"],
    );
    await expect(f.services.products.deleteView(f.carol, view.id)).rejects.toThrow(ForbiddenError);
    await f.services.products.deleteView(f.alice, view.id);
    expect(await f.services.products.listViews(f.alice, f.project.id)).toEqual([]);
  });
});
