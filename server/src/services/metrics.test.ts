/** Project metrics on both backends: counts, their history and who may read them. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError } from "../domain/errors.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import { serviceBackends } from "../testing/backends.js";
import { type Fixture, createFixture } from "../testing/fixture.js";

describe.each(serviceBackends)("Metrics on $name", (backend) => {
  let storage: StorageAdapter;
  let cleanup: () => Promise<void>;
  let f: Fixture;

  const onDay = (day: string) => vi.setSystemTime(`${day}T09:00:00.000Z`);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onDay("2026-03-01");
    ({ storage, cleanup } = await backend.create());
    f = await createFixture(storage);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await cleanup();
  });

  const metrics = (ctx = f.carol) => f.services.metrics.projectMetrics(ctx, f.project.id);

  it("counts tasks over time, also those deleted alone or with their plan", async () => {
    await f.task("Design");
    const review = await f.task("Review", { duration: 0 });
    await f.task("Build", { planId: f.planB.id });
    onDay("2026-03-04");
    await f.services.items.delete(f.alice, review.id, review.version);
    onDay("2026-03-09");
    await f.services.plans.delete(f.admin, f.planB.id, f.planB.version);

    const m = await metrics();
    expect(m).toMatchObject({ tasks: 1, workPackages: 0, products: 0, workPackageHistory: [] });
    expect(m.taskHistory).toEqual([
      { date: "2026-03-01", count: 3 },
      { date: "2026-03-04", count: 2 },
      { date: "2026-03-09", count: 1 },
    ]);
  });

  it("counts work packages once, whatever the number of WBSes, and not summaries", async () => {
    const { wbs, products } = f.services;
    const first = await wbs.createWBSProject(f.admin, f.project.id, {
      name: "A",
      description: "",
      projectNumber: 1,
    });
    await wbs.createWBSProject(f.admin, f.project.id, {
      name: "B",
      description: "",
      projectNumber: 2,
    });
    const add = (title: string, isWorkPackage: boolean) =>
      wbs.createElement(f.admin, first.id, { wbsProjectId: first.id, title, isWorkPackage });
    const summary = await add("Phase", false);
    const a = await add("Dig", true);
    await add("Pour", true);
    await products.create(f.alice, f.project.id, { title: "Report", productType: "DOCUMENT" });
    onDay("2026-03-06");
    await wbs.deleteElement(f.admin, a.id);
    await wbs.deleteElement(f.admin, summary.id);

    const m = await metrics();
    expect(m).toMatchObject({ tasks: 0, workPackages: 1, products: 1 });
    expect(m.workPackageHistory).toEqual([
      { date: "2026-03-01", count: 2 },
      { date: "2026-03-06", count: 1 },
    ]);
    const log = await f.services.audit.list(f.admin, f.project.id, a.id);
    expect(log.map((e) => [e.action, e.origin, e.details.title])).toEqual([
      ["create_wbs_element", "UI", "Dig"],
      ["delete_wbs_element", "UI", "Dig"],
    ]);
  });

  it("counts products over time, also deleted ones", async () => {
    const { products } = f.services;
    const add = (title: string) =>
      products.create(f.alice, f.project.id, { title, productType: "DOCUMENT" });
    const report = await add("Report");
    await add("Manual");
    onDay("2026-03-05");
    await products.delete(f.alice, report.id);
    expect(await metrics()).toMatchObject({
      products: 1,
      productHistory: [
        { date: "2026-03-01", count: 2 },
        { date: "2026-03-05", count: 1 },
      ],
    });
  });

  it("counts completed tasks over time; an activity while all its subtasks are", async () => {
    const { items } = f.services;
    const phase = await f.task("Phase");
    const dig = await f.task("Dig", { parentId: phase.id });
    const pour = await f.task("Pour", { parentId: phase.id, progress: 100 });
    onDay("2026-03-03");
    await items.setProgress(f.alice, dig.id, 100);
    onDay("2026-03-05");
    const digNow = await items.setProgress(f.alice, dig.id, 60);
    onDay("2026-03-08");
    await items.setProgress(f.alice, dig.id, 100);
    onDay("2026-03-10");
    await items.delete(f.alice, pour.id, (await storage.get("task", pour.id))!.version);
    expect(digNow.progress).toBe(60);

    const m = await metrics();
    // Pour from the start; Dig and with it Phase on the 3rd until the 5th, and from the 8th;
    // Pour's deletion leaves Phase complete with Dig alone.
    expect(m.completedTaskHistory).toEqual([
      { date: "2026-03-01", count: 1 },
      { date: "2026-03-03", count: 3 },
      { date: "2026-03-05", count: 1 },
      { date: "2026-03-08", count: 3 },
      { date: "2026-03-10", count: 2 },
    ]);
  });

  it("counts completed work packages over time", async () => {
    const { wbs } = f.services;
    const w = await wbs.createWBSProject(f.admin, f.project.id, {
      name: "A",
      description: "",
      projectNumber: 1,
    });
    const dig = await wbs.createElement(f.admin, w.id, { wbsProjectId: w.id, title: "Dig" });
    onDay("2026-03-04");
    await wbs.setElementProgress(f.admin, dig.id, 100);
    onDay("2026-03-06");
    await wbs.deleteElement(f.admin, dig.id);
    expect((await metrics()).completedWorkPackageHistory).toEqual([
      { date: "2026-03-04", count: 1 },
      { date: "2026-03-06", count: 0 },
    ]);
  });

  it("counts completed products over time, also those created complete", async () => {
    const { products } = f.services;
    const report = await products.create(f.alice, f.project.id, {
      title: "Report",
      productType: "DOCUMENT",
    });
    await products.create(f.alice, f.project.id, {
      title: "Manual",
      productType: "DOCUMENT",
      progress: 100,
    });
    onDay("2026-03-04");
    const done = await products.update(f.alice, report.id, {
      version: report.version,
      progress: 100,
    });
    onDay("2026-03-06");
    await products.update(f.alice, report.id, { version: done.version, progress: 50 });
    expect((await metrics()).completedProductHistory).toEqual([
      { date: "2026-03-01", count: 1 },
      { date: "2026-03-04", count: 2 },
      { date: "2026-03-06", count: 1 },
    ]);
  });

  it("counts positions, and those held by a project member, over time", async () => {
    const { organizations } = f.services;
    const team = await organizations.create(f.alice, f.project.id, { name: "Team" });
    const pm = await organizations.createPosition(f.alice, team.id, {
      title: "PM",
      userId: f.alice.user.id,
    });
    const qa = await organizations.createPosition(f.alice, team.id, {
      title: "QA",
      parentId: pm.id,
    });
    onDay("2026-03-03");
    await organizations.updatePosition(f.alice, qa.id, {
      version: qa.version,
      userId: f.bob.user.id,
    });
    onDay("2026-03-05");
    await organizations.deletePosition(f.alice, pm.id);
    const other = await organizations.create(f.alice, f.project.id, { name: "Board" });
    await organizations.createPosition(f.alice, other.id, { title: "Chair" });
    onDay("2026-03-07");
    await organizations.delete(f.alice, team.id);

    const m = await metrics();
    expect(m.positions).toBe(1);
    expect(m.positionHistory).toEqual([
      { date: "2026-03-01", count: 2 },
      { date: "2026-03-07", count: 1 },
    ]);
    expect(m.heldPositionHistory).toEqual([
      { date: "2026-03-01", count: 1 },
      { date: "2026-03-03", count: 2 },
      { date: "2026-03-05", count: 1 },
      { date: "2026-03-07", count: 0 },
    ]);
  });

  it("is for members of the project only", async () => {
    await expect(metrics(f.outsider)).rejects.toThrow(ForbiddenError);
  });

  it("keeps the widgets with the workspace", async () => {
    const { workspaces } = f.services;
    const viewState = {
      expandedProjectIds: [],
      metricWidgets: [{ kind: "taskSize" as const, wide: true, range: "year" as const }],
    };
    const saved = await workspaces.save(f.carol, f.project.id, null, {
      name: "Default",
      layout: {},
      viewState,
    });
    expect(saved.viewState).toEqual(viewState);
    expect((await workspaces.list(f.carol, f.project.id))[0]!.viewState).toEqual(viewState);
  });
});
